# What this fork adds

Everything here is on top of [HomeTiles](https://github.com/GalusPeres/HomeTiles) v0.9.13. The original [tile documentation](https://galusperes.github.io/tiles/) covers all the rest. The settings below are in the Web Admin, in the tile's own settings.

## Energy Summary tile

Today's energy and costs in three columns: where the energy **came from**, where it **went**, and the **cost today** (net cost, bought and sold, the price paid per kWh against the market average, and what solar and battery saved). It needs at least 4 x 2 cells.

One Home Assistant entity, for example a template sensor, holds all figures in its state:

```text
v1|17.67,15.76,19.94|14.01,18,15.9,5.45|6.88,1.01,0.3301,5.40
```

| Part | Values, in this order |
| --- | --- |
| `v1` | Version of the format |
| Came from, kWh | solar, battery, grid |
| Went to, kWh | house without the heat pump, heat pump, battery, sold to the grid |
| Money | bought in EUR, sold in EUR, average market price in EUR/kWh, saved in EUR |

An empty field shows a dash. Any other form shows the tile as unavailable.

**Cost history:** a tap opens the Energy popup of an Energy Dashboard source on **Month**, with a bar per day. The default, `grid_total_cost`, is the grid's net cost.

## Energy tile

- **Display: Daylight** shows only the hours from one hour before sunrise to one hour after sunset. Without sun times it uses 06:00-20:00.
- A source counted in MWh or Wh is shown in kWh, on the tile and in its popup.

## Sensor tile

- **Range:** **Last 24 h**, or **Today** from midnight to now on an axis of the whole day. A daily counter then no longer drops to 0 in the middle of the graph. The popup's **24H** button reads **Today** and shows the same day.
- **No value:** **Join** carries the last value on, as in Home Assistant's own graphs. **Gap** leaves those hours empty, on the tile and in its popup.
- **Tap opens:** instead of its own popup, the tile opens another tile's popup in any folder, a Camera tile in full screen, or a Weather tile's popup on today's hours (**By hour**). Closing it returns to the page you tapped on. If the chosen tile no longer exists, the tile opens its own popup; on the screensaver it always does.
- **Forecast entity:** an entity whose state holds the coming values as `<epoch>|<minutes>|<value×1000>,…`. For example, `1795707000|15|554,559,567` means 0.554, 0.559 and 0.567, one every 15 minutes from that moment. **24H** and **6H** then show half their span measured and the next half as a dotted forecast. A Home Assistant state holds at most 255 characters.

## Power Flow tile

The tile's color rules color the battery by its charge in percent. It stays pink while it charges; without rules or a known charge it is teal.

## Weather popup

- A tap on the Weather tile always opens the days.
- In today's hours the forecast is dotted. With a **Temperature sensor** set, the hours up to now show the measured temperature as a solid line.

## Web Admin

- The preview draws Sensor graphs, Energy bars and the Energy Summary tile with the panel's own data, and keeps line breaks in values. A graph can appear about a minute later than on the panel, and an entity you just picked has no graph until the tile is saved.
- A download (screenshot, file or log) stops at a failed microSD read. Before, such a read could freeze the panel until a reset.

## Values with several lines

A value with line breaks keeps all its lines after a restart or a new connection. Before, only the first line was left until the value changed.

## CrowPanel Advanced 10.1

The build profile `crowpanel_p4_10_1` uses the original project's CrowPanel driver, with these differences:

- **Own firmware identity** (`elecrow_crowpanel_p4_10_1`), so an update from the original project's releases can't replace this version by accident.
- **Display start-up:** the supply behind the display's reset line is switched on before the display starts. Without it the screen stayed black on our board.
- **Touch start-up:** one defined reset of the touch controller, so it is found at the first attempt.
- **Picture orientation:** the default is turned by 180 degrees compared with the original.
- **microSD:** 20 MHz instead of 10 MHz. A read that fails because the card is slow is tried once more.

The differences are marked with `DEVICE_ELECROW_CROWPANEL_P4_10_1` in the code.

## Build and flash

Tested on board V1.2 with an ESP32-P4 revision 1.3.

**Tools.** You need the Arduino IDE, Node.js, arduino-esp32 4.0.0 and a few libraries in fixed versions. The comments at the top of [`tools/build-firmware-local.ps1`](tools/build-firmware-local.ps1) say which ones and where they go. Run `npm ci --ignore-scripts` once in this folder.

**Build:**

```powershell
.\tools\build-firmware-local.ps1 -Profile crowpanel_p4_10_1 -SkipTests
```

`-SkipTests` skips the test suite, because some of its tests fail on Windows. If the compiler can't find its own files, the paths are too long: map the ESP32 folder to a drive letter with `subst` and set `HOMETILES_ESP32_DATA`, as the script's comments explain.

The files are in `build\local-safe-crowpanel_p4_10_1`. Replace `COM7` with your own port. The commands use [uv](https://docs.astral.sh/uv/) to run `esptool`.

**First install.** This overwrites what is on the panel, so back up its flash first:

```powershell
uvx --from esptool esptool --chip esp32p4 --port COM7 --baud 921600 write-flash 0x0 build\local-safe-crowpanel_p4_10_1\HomeTiles.ino.merged.bin
```

**Update over USB.** This keeps the settings and tiles:

```powershell
uvx --from esptool esptool --chip esp32p4 --port COM7 --baud 921600 write-flash 0x10000 build\local-safe-crowpanel_p4_10_1\HomeTiles.ino.bin
```

This writes the first app slot. If the panel was updated over WiFi since, it may start from the second slot instead.

## Branches

- **`master`** is this fork.
- **`upstream-main`** is an unchanged copy of the original project's `main`.
