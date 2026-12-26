# Weather Dashboard

A weather app in plain HTML, CSS and JavaScript. Search for any city, or use your location, to see the weather, air quality, sun and moon.

**[Try it live](https://ankitachakraborty.in/apps/weather/)**

## What it shows

- Current weather, the next 24 hours and a 10-day forecast
- UV index, feels-like temperature, rain and snow, visibility, humidity and dew point
- Pressure and its 3-hour trend, wind speed, direction and gusts, and an optional wind map
- Today's high compared with the average for this week over the last 10 years
- Air quality, on India's scale for places in India and the US scale elsewhere
- Sunrise and sunset, moon phase, and the next moonrise or moonset
- City suggestions as you type, recent cities, and a °C / °F switch

## Run it

Open `weather-app/index.html` in a browser. There is nothing to install and no API key.

## How it works

- `script.js` asks [Open-Meteo](https://open-meteo.com/) for the forecast, air quality and past temperatures at the same time where it can. If air quality or past averages fail, the rest of the page still works.
- Dials, moon and sun path are drawn as SVG.
- Place names from the search are added as text, never as HTML.
- Recent cities and the temperature unit are kept in the browser with `localStorage`.

## Good to know

- India's official AQI uses up to eight pollutants. This app estimates it from the 24-hour averages of PM2.5 and PM10 only, so it can differ from the official figure.
- Forecasts can be wrong. Check official warnings in bad weather.

## Credit

Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), air quality from CAMS, moon calculations by [SunCalc](https://github.com/mourner/suncalc), wind map by [Windy.com](https://www.windy.com/).

Made by Ankita Chakraborty
