const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

/* ---------- i18n ---------- */

const ZH = (vscode.env.language || '').toLowerCase().startsWith('zh');
const MSG = {
  idle: ['HSPICE Ready', 'HSPICE 待命'],
  idleTip: ['Click ▶ on a netlist tab (or press Ctrl+Alt+R) to start a simulation', '按下 netlist 分頁右上角的 ▶（或 Ctrl+Alt+R）開始模擬'],
  running: ['HSPICE Running {0}', 'HSPICE 模擬中 {0}'],
  runningTip: ['Simulating {0}\nClick to stop', '正在模擬 {0}\n點一下可停止模擬'],
  stopped: ['HSPICE Stopped ({0})', 'HSPICE 已停止 ({0})'],
  stoppedTip: ['Simulation of {0} was stopped by user', '{0} 的模擬已被手動停止'],
  failed: ['HSPICE Failed ({0})', 'HSPICE 失敗 ({0})'],
  done: ['HSPICE Done ({0})', 'HSPICE 完成 ({0})'],
  finTip: ['{0}\nExit code: {1}', '{0}\n結束代碼：{1}'],
  openLisTip: ['\nClick to open the .lis file', '\n點一下開啟 .lis 檔'],
  exeNotFound: [
    'Cannot find {0}. Set "hspiceRunner.{1}" to its full path, or add it to PATH.',
    '找不到 {0}。請在設定 hspiceRunner.{1} 填入完整路徑，或將它加入 PATH。',
  ],
  openSettings: ['Open Settings', '開啟設定'],
  alreadyRunning: ['An HSPICE simulation is already running.', 'HSPICE 模擬已在執行中。'],
  noNetlist: [
    'Open and focus the netlist to simulate (.sp / .cir / .spi / .net) first.',
    '請先開啟並切換到要模擬的 netlist（.sp / .cir / .spi / .net）。',
  ],
  workDir: ['  (working directory: {0})', '  (工作目錄：{0})'],
  cantRun: ['[Failed to start hspice] {0}', '[無法執行 hspice] {0}'],
  endBanner: ['===== Exit code {0}, elapsed {1} =====', '===== 結束代碼 {0}，耗時 {1} ====='],
  lisSummary: ['.lis: {0} error / {1} warning', '.lis：{0} error / {1} warning'],
  lisNotFound: ['.lis file not found.', '找不到 .lis 檔。'],
  lisOpenFail: ['Cannot open {0}: {1}', '無法開啟 {0}：{1}'],
  simFailed: ['HSPICE simulation failed: {0}', 'HSPICE 模擬失敗：{0}'],
  openLis: ['Open .lis', '開啟 .lis'],
  showOutput: ['Show Output', '查看輸出'],
  noRunning: ['No HSPICE simulation is running.', '目前沒有正在執行的 HSPICE 模擬。'],
  userStop: ['[Stopped by user]', '[使用者停止模擬]'],
  noWaveNetlist: ['Open the netlist whose waveforms you want to view first.', '請先開啟要查看波形的 netlist。'],
  noWaveFiles: [
    'No waveform files (.tr0 / .ac0 / .sw0) found for {0}. Run the simulation first and make sure the netlist has ".option post".',
    '找不到 {0} 的波形檔（.tr0 / .ac0 / .sw0）。請確認已跑過模擬，且 netlist 中有 .option post。',
  ],
  pickWave: ['Select waveform files to open in WaveView', '選擇要在 WaveView 開啟的波形檔（可複選）'],
  waveFail: ['Failed to start WaveView: {0}', '無法啟動 WaveView：{0}'],
  tr: ['Transient', '暫態'],
  ac: ['AC', 'AC'],
  sw: ['DC sweep', 'DC sweep'],
};
function t(key, ...args) {
  let s = MSG[key][ZH ? 1 : 0];
  args.forEach((a, i) => { s = s.split(`{${i}}`).join(String(a)); });
  return s;
}

/* ---------- 狀態 ---------- */

let statusItem;
let output;
let timer;
let child;
let startTime = 0;
let lastNetlist;
let stoppedByUser = false;
let finishing = false;

const SPICE_EXT = /\.(sp|cir|spi|net)$/i;
const WAVE_EXT = /\.(tr|ac|sw)\d+$/i;
const IS_WIN = process.platform === 'win32';

/* ---------- 執行檔自動搜尋 ---------- */

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function findInPath(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    for (const n of names) {
      const p = path.join(d, n);
      if (isFile(p)) return p;
    }
  }
  return undefined;
}

function subdirs(base, re) {
  try {
    return fs.readdirSync(base, { withFileTypes: true })
      .filter(e => e.isDirectory() && re.test(e.name))
      .map(e => e.name)
      .sort()
      .reverse() // 版本號較新的通常排在後面，反轉後優先使用
      .map(n => path.join(base, n));
  } catch { return []; }
}

function synopsysRoots() {
  const roots = [process.env.SYNOPSYS, process.env.SYNOPSYS_HOME];
  if (IS_WIN) roots.push('C:\\synopsys', 'D:\\synopsys', 'C:\\Program Files\\synopsys');
  else roots.push('/usr/synopsys', '/opt/synopsys', '/tools/synopsys', path.join(require('os').homedir(), 'synopsys'));
  return [...new Set(roots.filter(Boolean))];
}

function resolveExe(setting, names, dirRe, relCandidates) {
  if (setting) {
    if (isFile(setting)) return setting;
    if (!/[\\/]/.test(setting)) return findInPath([setting, ...(IS_WIN ? [setting + '.exe'] : [])]);
    return undefined;
  }
  const inPath = findInPath(names);
  if (inPath) return inPath;
  for (const root of synopsysRoots()) {
    for (const dir of subdirs(root, dirRe)) {
      for (const rel of relCandidates) {
        const p = path.join(dir, rel);
        if (isFile(p)) return p;
      }
    }
  }
  return undefined;
}

function resolveHspice(setting) {
  return resolveExe(
    setting,
    IS_WIN ? ['hspice.exe'] : ['hspice'],
    /^hspice/i,
    IS_WIN ? ['WIN64\\hspice.exe', 'BIN\\hspice.exe', 'hspice.exe'] : ['hspice/bin/hspice', 'bin/hspice']
  );
}

function resolveWaveView(setting) {
  return resolveExe(
    setting,
    IS_WIN ? ['wv.exe'] : ['wv'],
    /wave\s*view|^wv/i,
    IS_WIN ? ['wv.exe', 'bin\\wv.exe', 'WIN64\\wv.exe'] : ['bin/wv', 'wv']
  );
}

/* ---------- 設定 ---------- */

function cfg() {
  const c = vscode.workspace.getConfiguration('hspiceRunner');

  // 移除 extraArgs 裡手動填的 -hpp / -mt N，改由勾選設定決定，避免重複
  const extra = [...(c.get('extraArgs') || [])];
  const cleaned = [];
  for (let i = 0; i < extra.length; i++) {
    const a = String(extra[i]).toLowerCase();
    if (a === '-hpp') continue;
    if (a === '-mt') { i++; continue; }
    cleaned.push(String(extra[i]));
  }
  const args = [];
  if (c.get('hpp')) args.push('-hpp');
  if (c.get('multiCpu')) {
    const n = Math.max(1, Math.floor(Number(c.get('multiCpuNumber')) || 1));
    args.push('-mt', String(n));
  }
  args.push(...cleaned);

  return {
    hspiceSetting: (c.get('hspicePath') || '').trim(),
    wvSetting: (c.get('waveviewPath') || '').trim(),
    args,
    env: c.get('env') || {},
    revealOutput: c.get('revealOutput'),
  };
}

function modeText() {
  const c = vscode.workspace.getConfiguration('hspiceRunner');
  const parts = [];
  if (c.get('hpp')) parts.push('HPP');
  if (c.get('multiCpu')) parts.push(`${c.get('multiCpuNumber')} CPU`);
  return parts.length ? ' · ' + parts.join(' · ') : '';
}

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function lisPath(netlist = lastNetlist) {
  if (!netlist) return undefined;
  const p = path.parse(netlist);
  return path.join(p.dir, p.name + '.lis');
}

function scanLis() {
  const f = lisPath();
  if (!f || !isFile(f)) return undefined;
  const lines = fs.readFileSync(f, 'latin1').split(/\r?\n/);
  const errors = [];
  const warnings = [];
  lines.forEach((line, i) => {
    if (/\*\*\s*error\s*\*\*/i.test(line)) errors.push({ i, line });
    else if (/\*\*\s*warning\s*\*\*/i.test(line)) warnings.push({ i, line });
  });
  return { errors, warnings };
}

function setRunningContext(isRunning) {
  vscode.commands.executeCommand('setContext', 'hspiceRunner.running', isRunning);
}

/* ---------- 狀態列 ---------- */

function showIdle() {
  statusItem.text = `$(circuit-board) ${t('idle')}${modeText()}`;
  statusItem.tooltip = t('idleTip');
  statusItem.command = undefined;
  statusItem.backgroundColor = undefined;
}

function showRunning() {
  statusItem.text = `$(sync~spin) ${t('running', fmt(Date.now() - startTime))}`;
  statusItem.tooltip = t('runningTip', path.basename(lastNetlist));
  statusItem.command = 'hspiceRunner.stop';
  statusItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
}

function showFinished(exitCode, scan) {
  const elapsed = fmt(Date.now() - startTime);
  const name = path.basename(lastNetlist);
  const hasLis = !!scan;
  statusItem.command = hasLis ? 'hspiceRunner.openLis' : undefined;
  statusItem.backgroundColor = undefined;

  if (stoppedByUser) {
    statusItem.text = `$(debug-stop) ${t('stopped', elapsed)}`;
    statusItem.tooltip = t('stoppedTip', name);
    return false;
  }
  const failed = exitCode !== 0 || (scan && scan.errors.length > 0);
  const detail = scan ? ` · ${scan.errors.length} error / ${scan.warnings.length} warning` : '';
  if (failed) {
    statusItem.text = `$(error) ${t('failed', elapsed)}${detail}`;
    statusItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
  } else {
    statusItem.text = `$(pass) ${t('done', elapsed)}${detail}`;
  }
  statusItem.tooltip = t('finTip', name, exitCode) + (hasLis ? t('openLisTip') : '');
  return failed;
}

/* ---------- 指令 ---------- */

async function exeMissing(label, settingName) {
  const pick = await vscode.window.showErrorMessage(t('exeNotFound', label, settingName), t('openSettings'));
  if (pick) vscode.commands.executeCommand('workbench.action.openSettings', `hspiceRunner.${settingName}`);
}

function activeNetlist() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.isUntitled) return undefined;
  const f = editor.document.uri.fsPath;
  return SPICE_EXT.test(f) || editor.document.languageId === 'spice' ? editor : undefined;
}

async function runSimulation() {
  if (child) {
    vscode.window.showWarningMessage(t('alreadyRunning'));
    return;
  }
  const editor = activeNetlist();
  if (!editor) {
    vscode.window.showErrorMessage(t('noNetlist'));
    return;
  }
  const c = cfg();
  const hspice = resolveHspice(c.hspiceSetting);
  if (!hspice) {
    await exeMissing(c.hspiceSetting || 'hspice', 'hspicePath');
    return;
  }
  if (editor.document.isDirty) await editor.document.save();

  lastNetlist = editor.document.uri.fsPath;
  const { dir, name, base } = path.parse(lastNetlist);
  const args = [...c.args, '-i', base, '-o', name];

  output.clear();
  if (c.revealOutput) output.show(true);
  output.appendLine(`> "${hspice}" ${args.join(' ')}`);
  output.appendLine(t('workDir', dir));
  output.appendLine('');

  stoppedByUser = false;
  startTime = Date.now();
  setRunningContext(true);
  showRunning();
  timer = setInterval(showRunning, 1000);

  try {
    // Linux/macOS：獨立 process group，停止時可連同 wrapper script 啟動的子程序一起結束
    child = cp.spawn(hspice, args, { cwd: dir, env: { ...process.env, ...c.env }, windowsHide: true, detached: !IS_WIN });
  } catch (err) {
    finish(-1, err);
    return;
  }
  child.stdout.on('data', d => output.append(d.toString()));
  child.stderr.on('data', d => output.append(d.toString()));
  child.on('error', err => finish(-1, err));
  child.on('close', code => finish(code === null ? -1 : code));
}

async function finish(exitCode, err) {
  if (finishing || (!child && !err)) return;
  finishing = true;
  child = undefined;
  clearInterval(timer);
  setRunningContext(false);

  if (err) output.appendLine('\n' + t('cantRun', err.message));

  const scan = scanLis();
  output.appendLine('');
  output.appendLine(t('endBanner', exitCode, fmt(Date.now() - startTime)));
  if (scan) {
    output.appendLine(t('lisSummary', scan.errors.length, scan.warnings.length));
    [...scan.errors, ...scan.warnings]
      .sort((a, b) => a.i - b.i)
      .forEach(x => output.appendLine(`  L${x.i + 1}: ${x.line.trim()}`));
  } else {
    output.appendLine(t('lisNotFound'));
  }

  const failed = showFinished(exitCode, scan);
  finishing = false;

  if (failed) {
    const pick = await vscode.window.showErrorMessage(
      t('simFailed', path.basename(lastNetlist)), t('openLis'), t('showOutput')
    );
    if (pick === t('openLis')) openLis();
    if (pick === t('showOutput')) output.show();
  }
}

function stopSimulation() {
  if (!child) {
    vscode.window.showInformationMessage(t('noRunning'));
    return;
  }
  stoppedByUser = true;
  output.appendLine('\n' + t('userStop'));
  if (IS_WIN) {
    // /T 連同子程序一起結束（例如 -mt / -hpp 多執行緒時）
    cp.exec(`taskkill /PID ${child.pid} /T /F`);
  } else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
  }
}

async function openLis() {
  const f = lisPath();
  output.appendLine(`[open .lis] ${f || '(no previous simulation)'}`);
  if (!f || !isFile(f)) {
    vscode.window.showInformationMessage(t('lisNotFound') + (f ? ` (${f})` : ''));
    return;
  }
  const uri = vscode.Uri.file(f);

  // 超過 50 MB 的檔案無法透過外掛 API 開啟，直接交給 VS Code 內建的開檔方式
  const LARGE = 50 * 1024 * 1024;
  let size = 0;
  try { size = fs.statSync(f).size; } catch { /* ignore */ }
  if (size >= LARGE) {
    output.appendLine(`[open .lis] large file (${(size / 1048576).toFixed(1)} MB), opening with VS Code`);
    try {
      await vscode.commands.executeCommand('vscode.open', uri);
    } catch (err) {
      output.appendLine(`[open .lis] vscode.open failed: ${err && err.message}`);
      vscode.window.showErrorMessage(t('lisOpenFail', f, err && err.message));
    }
    return;
  }

  try {
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.Active });
  } catch (err) {
    output.appendLine(`[open .lis] openTextDocument failed: ${err && err.message}`);
    try {
      // 後備方式：交給 VS Code 用預設的編輯器開啟（例如被判定為二進位或過大的檔案）
      await vscode.commands.executeCommand('vscode.open', uri);
    } catch (err2) {
      output.appendLine(`[open .lis] vscode.open failed: ${err2 && err2.message}`);
      vscode.window.showErrorMessage(t('lisOpenFail', f, (err2 && err2.message) || (err && err.message)));
    }
  }
}

async function openWave() {
  const editor = activeNetlist();
  const netlist = editor ? editor.document.uri.fsPath : lastNetlist;
  if (!netlist) {
    vscode.window.showErrorMessage(t('noWaveNetlist'));
    return;
  }
  const c = cfg();
  const wvExe = resolveWaveView(c.wvSetting);
  if (!wvExe) {
    await exeMissing(c.wvSetting || 'WaveView (wv)', 'waveviewPath');
    return;
  }

  const { dir, name } = path.parse(netlist);
  const files = fs.readdirSync(dir)
    .filter(f => f.toLowerCase().startsWith(name.toLowerCase() + '.') && WAVE_EXT.test(f))
    .sort();
  if (files.length === 0) {
    vscode.window.showWarningMessage(t('noWaveFiles', name));
    return;
  }
  let chosen = files;
  if (files.length > 1) {
    const items = files.map(f => ({ label: f, description: t(f.match(WAVE_EXT)[1].toLowerCase()) }));
    const sel = await vscode.window.showQuickPick(items, { canPickMany: true, placeHolder: t('pickWave') });
    if (!sel || sel.length === 0) return;
    chosen = sel.map(s => s.label);
  }
  const wv = cp.spawn(wvExe, chosen.map(f => path.join(dir, f)), {
    cwd: dir,
    env: { ...process.env, ...c.env },
    detached: true,
    stdio: 'ignore',
  });
  wv.on('error', err => vscode.window.showErrorMessage(t('waveFail', err.message)));
  wv.unref();
}

function showDetectedPaths() {
  const c = cfg();
  output.show(true);
  output.appendLine(`hspice   : ${resolveHspice(c.hspiceSetting) || '(not found)'}`);
  output.appendLine(`WaveView : ${resolveWaveView(c.wvSetting) || '(not found)'}`);
  output.appendLine(`args     : ${c.args.join(' ') || '(none)'}`);
}

function activate(context) {
  output = vscode.window.createOutputChannel('HSPICE');
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  showIdle();
  statusItem.show();
  setRunningContext(false);

  context.subscriptions.push(
    output,
    statusItem,
    { dispose: () => { clearInterval(timer); if (child) stopSimulation(); } },
    vscode.commands.registerCommand('hspiceRunner.run', runSimulation),
    vscode.commands.registerCommand('hspiceRunner.stop', stopSimulation),
    vscode.commands.registerCommand('hspiceRunner.wave', openWave),
    vscode.commands.registerCommand('hspiceRunner.openLis', openLis),
    vscode.commands.registerCommand('hspiceRunner.showOutput', () => output.show()),
    vscode.commands.registerCommand('hspiceRunner.showPaths', showDetectedPaths),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('hspiceRunner') && !child && statusItem.command === undefined) showIdle();
    })
  );
}

function deactivate() {
  clearInterval(timer);
  if (child) stopSimulation();
}

module.exports = { activate, deactivate };
