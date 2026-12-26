# HomeTiles for the Elecrow CrowPanel 10.1

A personal fork of **[GalusPeres/HomeTiles](https://github.com/GalusPeres/HomeTiles)**, the touch dashboards for Home Assistant on ESP32 displays. It is based on HomeTiles v0.9.13.

This page only covers what is different here. For everything else, use the original project:

| Looking for | Go to |
| --- | --- |
| What HomeTiles is, live demo, web installer | [galusperes.github.io](https://galusperes.github.io/) |
| First dashboard and all tiles | [First dashboard](https://galusperes.github.io/first-dashboard/) · [Tiles](https://galusperes.github.io/tiles/) |
| Supported panels | [Panels](https://galusperes.github.io/panels/) |
| Home Assistant integration | [HomeTiles Bridge](https://github.com/GalusPeres/HomeTiles-Bridge) (this fork uses it unchanged) |
| Help and updates | [Troubleshooting](https://galusperes.github.io/faq/) · [Releases](https://github.com/GalusPeres/HomeTiles/releases) |

The other documents in this repository, including the `docs` folder, are the original project's and are kept as they are.

## Why this fork exists

It started in November 2026 to run HomeTiles on the **Elecrow CrowPanel Advanced 10.1" (ESP32-P4, board V1.2)**, which HomeTiles did not support at the time. The original project has since added its own support for this panel, and the fork now builds on that driver. **If you only want HomeTiles on a CrowPanel, use the original.**

What remains here are a few adjustments for that panel and a set of extra features, mostly for following energy use, prices and a heat pump.

## Screenshots

Taken on the CrowPanel, with the clock removed.

### Home

Next hours and Rain are Sensor tiles that open the hourly weather and the full-screen rain radar. Grid price opens a graph with the coming hours, and the battery takes its color from its charge.

<img src="docs/images/fork/home.png" alt="Home page: power flow, energy advice, weather, next hours, rain, heat pump, grid price, humidity, ventilation and air quality" width="100%">

### Energy

The Energy Summary tile, solar bars limited to daylight hours, and a battery graph that shows today.

<img src="docs/images/fork/energy.png" alt="Energy page: where today's energy came from and went, today's cost, and graphs of solar production, total use and battery charge" width="100%">

### Climate

Graphs that run from midnight. The flow temperature leaves a gap whenever the heat pump gives no value.

<img src="docs/images/fork/climate.png" alt="Climate page: heat pump status and power, room, outside, hot water and flow temperature graphs, and target temperatures" width="100%">

## What is different

Compared with HomeTiles v0.9.13. How each one works and is set up is in **[FORK.md](FORK.md)**.

| Area | Change |
| --- | --- |
| **Energy Summary tile** | New tile: where today's energy came from, where it went and what it cost |
| **Energy tile** | Bars for daylight hours only; sources in MWh or Wh are shown in kWh |
| **Sensor graphs** | Range **Today**; hours without a value can stay empty |
| **Sensor popup** | A forecast entity adds the coming hours as a dotted line |
| **Sensor tap** | A tile can open another tile's popup, a camera in full screen or the hourly weather |
| **Power Flow** | The battery's color follows its charge |
| **Weather popup** | Today shows measured temperatures up to now, then the forecast as a dotted line |
| **Web Admin preview** | Draws graphs, bars and the Energy Summary, and keeps line breaks in values |
| **Reliability** | Line breaks in values survive a restart; a failed microSD read no longer freezes the panel during a download |
| **CrowPanel** | Own firmware identity, display and touch start-up, picture orientation, faster microSD with a retry |

## Install

There are **no ready-made downloads** for this fork; you build it yourself on Windows and flash it over USB. The steps are in [FORK.md](FORK.md#build-and-flash). This version is only used and tested on the CrowPanel above; the other panels' profiles are still in the code but untested here.

## Problems

If something also happens with the original firmware, please [report it there](https://github.com/GalusPeres/HomeTiles/issues). Please don't report problems with the features listed above to the original project.

## Credits and license

HomeTiles is made by [GalusPeres](https://github.com/GalusPeres). If you like it, [support the original author](https://buymeacoffee.com/galusperes). Free and open source under the [MIT License](LICENSE).
