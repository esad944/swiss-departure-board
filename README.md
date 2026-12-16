# Swiss Departure Board

A live departure board for any bus, tram or train stop in Switzerland. Search for your stops, pick lines and directions, and put the board on a spare tablet, an old laptop or a browser tab.

![Settings page with a live preview of the board](docs/settings.png)

It is a static web page: no server, no account, no build step, no dependencies.

## Getting started

Download the project and open `index.html` in a browser. The settings page opens on the first visit:

1. Search for a stop and choose the lines and directions you need. Night lines are included and marked.
2. Rename, reorder or adjust the rows. You can mention a stop on the way, or let a night line share the row with its day line.
3. Choose a style and open the board.

Your board is saved in the browser. To move it to another device, copy the link at the bottom of the settings. The link contains the whole board.

To use the board on other devices, put the folder on any web server, for example with GitHub Pages: *Settings → Pages → Deploy from a branch*.

## Styles

| E-ink | Color | Classic |
|---|---|---|
| ![](docs/eink.png) | ![](docs/color.png) | ![](docs/classic.png) |

- **E-ink** is pure black and white and made for 800 × 480 pixels, a common size of 7.5 inch e-ink displays. With few rows the text gets larger. The settings page tells you when a board has too many rows. Firmware for a display is not part of this project yet.
- **Color** shows countdowns and turns dark at night.
- **Classic** looks like a split-flap board and shows planned times.

Color and Classic use the official line colors: trains look like the [pictograms of SBB](https://icons.app.sbb.ch), S-Bahn lines have the color of their regional network map, trams and buses have the colors of their local operator. You can also choose your own color for a row.

Instead of 0' the countdown shows a symbol of the tram, bus or train that is about to leave, as on the displays at Swiss stops. It blinks in the Color style, but not on E-ink.

All styles show delays, cancellations and a warning when the data is out of date.

## Languages

The board and the settings are available in German, French, Italian and English. A new board starts in the language of the browser. You can change it at the top of the settings, and it is part of the link when you share a board.

The words on the board follow the Swiss public transport standard for passenger information ([BS-KI](https://www.tp-info.ch)) and the translations SBB uses in its [open source components](https://github.com/sbb-design-systems/lyne-components), for example *ca. 5' später*, *env. 5' plus tard* and *ca. 5' di ritardo*. Stop names are never translated.

To add a language, add a block to `js/texts.js`.

## URL parameters

| Parameter | Meaning |
|---|---|
| `?time=2026-12-16T21:00` | Show the board at another point in time |
| `?simulate` | Add made-up delays and cancellations |
| `?widget` | Show only the board, as wide as the window |

## How it works

| File | Content |
|---|---|
| `js/api.js` | Requests to the timetable API, detection of lines and directions |
| `js/colors.js` | Official colors of the lines |
| `js/sbahn.js` | S-Bahn colors of each region, with their sources |
| `js/config.js` | Format, validation and storage of a board, shared links |
| `js/board.js` | Loading departures and drawing the board |
| `js/settings.js` | Settings page |
| `js/texts.js` | All texts in all languages, with the sources of the official terms |
| `js/example.js` | Example board |

A row does not store a destination but the next few stops of its direction. That way a departure still matches when it ends early or continues to another destination.

The board refreshes once a minute and pauses while its tab is hidden. It requests about the next hour with live data. Later departures are loaded at most once an hour, and only if a row needs them.

## Data

Timetable and real-time data: [opentransportdata.swiss](https://opentransportdata.swiss), requested through the [transport.opendata.ch](https://transport.opendata.ch) API. The API is free and shared by many applications, so please keep the refresh interval at one minute or more.

Colors of trams and buses: [search.ch](https://search.ch/fahrplan/api/help), requested once a week per stop. Without them the board still works, in neutral colors.

This is a private project and not affiliated with any transport company.

## License

[MIT](LICENSE). The license covers the code, not the timetable data, which has its own [terms of use](https://opentransportdata.swiss/en/terms-of-use/).
