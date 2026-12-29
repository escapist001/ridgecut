# Ridgecut

## Users
Hikers, riders and runners who have a GPX file and want to show the feel of their route. The audience includes people opening a shared image on a phone.

## Purpose
Make a relief model from a recording. Inspect the distance profile, remove private stretches at either end and export a poster or an animated route locally. Demo scenes are illustrations and should never guide a trip.

## Context
Single-page editor, desktop and mobile, GitHub Pages. No account, telemetry or file upload. The user must ask for terrain when importing a track. The elevation source sees tile requests. Local mode must work without requests for the route area. Export includes a title and visual context, so a person may still recognise places.

## Stack
TypeScript, React, Three.js, web workers, WebCodecs. Local assets and public elevation data. No backend. Russian and English.
