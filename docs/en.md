# Ridgecut

**[Open the editor](https://escapist001.github.io/ridgecut/)** · [Watch the six-second film](https://github.com/escapist001/ridgecut/releases/download/v1.0.0/Matterhorn.mp4) · [Download the poster](https://github.com/escapist001/ridgecut/releases/download/v1.0.0/Matterhorn.png) · [По-русски](../README.md)

<a href="https://escapist001.github.io/ridgecut/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="preview/cover.jpg">
    <img src="preview/cover.webp" alt="Ridgecut compares the Matterhorn and Grand Canyon elevation profiles at the same percentage of each route" width="100%">
  </picture>
</a>

[Editable Matterhorn project](https://github.com/escapist001/ridgecut/releases/download/v1.1.0/Matterhorn.ridgecut) · [Magazine cover](https://github.com/escapist001/ridgecut/releases/download/v1.1.0/Magazine.png)

Turn a hike recorded on a watch into a relief map, a print or a short film. Drag along the elevation profile to find a pass, a campsite or a viewpoint. Add up to three labels. Each one appears as the line reaches it.

Try [Matterhorn](https://escapist001.github.io/ridgecut/), [Mount Fuji at night](https://escapist001.github.io/ridgecut/?scene=fuji&look=ink) or [Grand Canyon in atlas view](https://escapist001.github.io/ridgecut/?scene=canyon&look=atlas). The terrain comes from [real elevation data](../CREDITS.md). The routes are fictional and unsuitable for navigation.

## Where is the steepest kilometre?

[![Exported cards showing climbs on the Matterhorn and Mount Fuji and a descent in the Grand Canyon](splits-en.jpg)](https://escapist001.github.io/ridgecut/?scene=fuji&view=splits)

[Try the Mount Fuji example](https://escapist001.github.io/ridgecut/?scene=fuji&view=splits). Its steepest kilometre starts at 13.05 km and ends 375 metres higher.

Open **Splits**, choose a distance and drag across the elevation profile. The map highlights the selected section. Use **Locate** to return to its midpoint in the editor.

Save a PNG of the visible route, export just the selected section as GPX, or download a CSV of all fixed splits without coordinates.

## Bring a recording

1. Drop a GPX track or route into the editor, or [download the sample](https://escapist001.github.io/ridgecut/sample.gpx). The limits are 12 MiB and 100,000 points.
2. Trim private stretches at either end. Check the title and labels before sharing. A distinctive landscape can still identify a place.
3. Optionally load the surrounding terrain. Choose the camera angle, relief scale and line colour.
4. Save a PNG with a 2160 px short edge or a 6, 12 or 18 second video with a 1080 px short edge. Choose from 4:5, 1:1, 9:16 and 16:9. Playback follows distance, so it skips pauses and pace changes.

Your GPX and edits stay in this tab. Export before closing it. Only a built-in scene and palette can be shared through the URL. If you request terrain, Amazon S3 receives your IP address and up to 16 tile addresses that reveal the approximate area. The terrain request covers a maximum of 250 km per side outside polar regions.

## Continue editing or share a section

The **Ridgecut** logo opens the project menu. A **.ridgecut** file stores the relief, camera, colours, labels and **the entire original route, including trimmed portions**. Keep it private. Drop it back into the editor to resume. Choose the export layout and byline again when ready to publish.

**Download trimmed GPX** creates a fresh file with just the visible coordinates and elevations. It omits names, labels, timestamps and sensor metadata.

**Compare routes** overlays a second GPX or example on the first profile. Choose kilometres to compare the same distance from each start or percentages to align the endpoints. Only the visible section of the first track is compared.

Choose Atlas, Magazine or Gallery in Export and add an optional byline.

## Inside the editor

[Track processing](../src/track.ts) preserves recording gaps and handles the antimeridian. The [climb search](../src/splits.ts) slides a fixed distance along each continuous run of elevation readings in linear time. It can find a climb between kilometre markers. Three.js draws a [height mesh](../src/relief.ts) shaded in a [Web Worker](../src/shade.worker.ts). The [video encoder](../src/video.ts) uses WebCodecs and Mediabunny with a MediaRecorder fallback. The output format, MP4 or WebM, depends on your browser.

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev`. For verification, run `npm test`, `npm run build` and `npm run test:e2e` in order. The local browser suite uses Chrome. GitHub Actions runs Chromium before deploying to Pages.
