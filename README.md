# Wox.Plugin.RImage

Compress selected images in Wox with the bundled [rimage](https://github.com/vlad-salone/rimage) CLI.

![Screenshot](./screenshot2.gif)

## Usage

Select one or more image files, open Wox selection query, then run the RImage result for quick compression. To choose settings for a single run, open the result's actions and select **Customize compression**. Set an optional resize expression (for example `50%`, `1000w`, or `800x600`) and quality for the selected JPEG, WebP, or AVIF files. PNG compression is lossless and has no quality setting.

The plugin settings control whether originals are replaced and whether metadata is removed. Resize and quality only apply to the current custom compression; the quick action uses the default quality and original dimensions.

# Install

```
wpm install RImage
```
