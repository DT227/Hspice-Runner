# HSPICE Runner

Run / stop HSPICE and open WaveView directly from VS Code, with simulation status in the status bar.

在 VS Code 直接執行／停止 HSPICE、開啟 WaveView，並在狀態列顯示模擬狀態。（[繁體中文說明](#繁體中文)）

<!-- TODO: add screenshots / GIF here, e.g.
![Run button and status bar](https://raw.githubusercontent.com/<user>/<repo>/main/images/demo.gif)
Images must use https URLs and must not be SVG. -->

> **Note:** This extension does **not** include HSPICE or WaveView. You need your own licensed installation of Synopsys HSPICE (and optionally Custom WaveView).

## Features

- **Editor title buttons** on SPICE netlists (`.sp`, `.cir`, `.spi`, `.net`):
  - ▶ **Run** – saves the file and runs `hspice -i <netlist> -o <name>` in the netlist's folder
  - ⏹ **Stop** – appears while a simulation is running; terminates hspice (and its worker processes)
  - 📈 **WaveView** – finds `.tr#` / `.ac#` / `.sw#` files for the netlist and opens the ones you pick in WaveView
- **Status bar**: Ready / Running (with elapsed time) / Done / Failed / Stopped, plus error and warning counts from the `.lis` file. Click to stop a running simulation, or to open the `.lis` afterwards.
- **HSPICE output panel**: live hspice output, followed by every `**error**` / `**warning**` line in the `.lis` with its line number.
- **HPP and multi-threading** switches in Settings (`-hpp`, `-mt N`).
- **Auto-detects** `hspice` and `wv`: PATH first, then common Synopsys install folders.
- No `tasks.json` needed. English and Traditional Chinese UI.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl+Alt+R` | Run simulation (or stop it while running) |
| `Ctrl+Alt+W` | Open waveforms in WaveView |

## Settings

| Setting | Default | Description |
|---|---|---|
| `hspiceRunner.hspicePath` | *(empty = auto-detect)* | Full path to `hspice` |
| `hspiceRunner.waveviewPath` | *(empty = auto-detect)* | Full path to WaveView (`wv`) |
| `hspiceRunner.hpp` | `false` | Add `-hpp` (HSPICE Precision Parallel) |
| `hspiceRunner.multiCpu` | `false` | Add `-mt N` |
| `hspiceRunner.multiCpuNumber` | `4` | `N` for `-mt` |
| `hspiceRunner.extraArgs` | `[]` | Other arguments, e.g. `["-gz"]` |
| `hspiceRunner.env` | `{}` | Extra environment variables, e.g. `{"SNPSLMD_LICENSE_FILE": "27000@licserver"}` |
| `hspiceRunner.revealOutput` | `true` | Show the output panel when a run starts |

Run **HSPICE: Show Detected Executable Paths** from the Command Palette to check which executables will be used.

## Tips

- Add `.option post` to your netlist so HSPICE writes waveform files.
- For syntax highlighting, install a SPICE language extension and associate `*.sp`, `*.cir`, `*.inc`, `*.lib` with `spice`.
- Working on a Linux server? Use the Remote - SSH extension; HSPICE Runner runs on the remote side.

## Disclaimer

HSPICE and WaveView are trademarks of Synopsys, Inc. This extension is an independent project and is not affiliated with or endorsed by Synopsys.

---

## 繁體中文

> 本外掛**不包含** HSPICE 或 WaveView，需自備已授權的 Synopsys HSPICE（以及 Custom WaveView）。

**功能**

- netlist（`.sp`、`.cir`、`.spi`、`.net`）分頁右上角的按鈕：▶ 執行、⏹ 停止（模擬中才出現）、📈 用 WaveView 開啟波形
- 狀態列顯示：待命／模擬中（計時）／完成／失敗／已停止，以及 `.lis` 中的 error、warning 數量
- 「HSPICE」輸出面板：即時顯示 hspice 輸出，結束後列出 `.lis` 中每一條 error / warning 及行號
- 設定中可勾選 HPP（`-hpp`）與多執行緒（`-mt N`）
- 自動搜尋 `hspice` 與 `wv`（先找 PATH，再找常見的 Synopsys 安裝資料夾）
- 不需要 `tasks.json`

**快捷鍵**：`Ctrl+Alt+R` 執行／停止，`Ctrl+Alt+W` 開啟 WaveView

**設定**：在設定中搜尋 `hspiceRunner`。若找不到執行檔，可執行指令「HSPICE: 顯示偵測到的執行檔路徑」確認，或在 `hspicePath`、`waveviewPath` 填入完整路徑。若出現 license 錯誤，可在 `env` 設定 `SNPSLMD_LICENSE_FILE`。

**聲明**：HSPICE 與 WaveView 為 Synopsys, Inc. 的商標。本外掛為獨立專案，與 Synopsys 無任何關聯。
