# Changelog visuals

The images in `public/images/changelog/` illustrate the main features in `CHANGELOG.md`, which the site shows at `/changelog`. They are produced by Playwright scenarios in `changelog.capture.ts`.

## Data

The captures show real posts: the public work of @pck404, exported from production to `fixtures/pck404.json` and loaded by `utils/seed.ts`. Forks and posts that mention other users are left out of the export, so the captures only show that user's work. A few things are staged around these posts: the playlist, the pairing of a visualizer program with a post, and last week's top pick.

To refresh the export, with the production URL and its public (anon) key:

```bash
SOURCE_SUPABASE_URL=... SOURCE_SUPABASE_ANON_KEY=... node capture/export-fixture.mjs pck404
```

## Run

Start Supabase locally (see the main README), then:

```bash
npm run capture:changelog
```

Like the E2E tests, this **resets the local database**. To capture a single visual:

```bash
npm run capture:changelog -- -g "focus mode"
```

Each image is saved as `public/images/changelog/<name>.webp`, and its size is printed. Keep each one under 500 KB: the run warns above that.

## Add a visual

1. Add a test to `changelog.capture.ts`. Use `captureStill` for a still image and `captureAnimation` for an animation (`utils/media.ts`). An animation records the screen while its scenario runs, so add short pauses where people need time to read.
2. Run it and look at the result.
3. In `CHANGELOG.md`, add the image after the list of the section that describes the feature, with a path from the repository root so that it also displays on GitHub:

   ```markdown
   ![What the image shows](public/images/changelog/<name>.webp)
   ```

Only illustrate the main features: every image stays in the Git history.
