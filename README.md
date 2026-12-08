# YouTube Dual Subtitles

A Chrome extension that shows YouTube subtitles in two languages at once, for example Spanish with English underneath. Handy for language learning.

![Spanish and English subtitle lines over a YouTube video](screenshots/subtitles.webp)

*Screenshot from [A Little Bit of Spanish While You Go About Your Day](https://www.youtube.com/watch?v=s09AsXLuJeM) by Spanish After Hours.*

## Features

- Two subtitle lines over the video: a primary language and a second language.
- If a video has no subtitles in the chosen language, YouTube's built-in auto-translation is used.
- Subtitle text can be selected and copied.
- Drag the subtitles anywhere on the video: hover over them and drag the **Move** button. The position is remembered. Double-click the button to reset it.
- Optional blur of the second language until you hover over it.
- Adjustable font size.
- Optional delay, so subtitles appear a little after the speech.

## Settings

Click the extension icon to open the settings:

![Settings popup](screenshots/settings.png)

## Install

The extension is not in the Chrome Web Store, so it is installed manually:

1. Download this repository: **Code → Download ZIP**, then unpack it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unpacked folder.
5. Open a YouTube video. Click the extension icon to choose languages and other settings.

To update, download the new version, replace the folder and press the reload button on the extension's card in `chrome://extensions`.

## Privacy

The extension works only on `youtube.com`. It collects nothing and sends nothing anywhere. Settings are stored in your browser's own extension storage.

## Notes

The extension relies on how the YouTube player loads subtitles, so it may stop working when YouTube changes its site.

## License

[MIT](LICENSE)
