# marcellobellocchi.github.io

My personal site and portfolio. Live at **https://marcellobellocchi.github.io**

## Stack

- [Astro](https://astro.build) - Static pages, JavaScript only where something is interactive
- TypeScript
- Tailwind CSS 4
- Github Pages, deployed via actions

The site is available in English and italian

## Running locally

You need Node.js 26 or later.

```shell
npm ci
npm run dev
```

Then open http://localhost:4321

| Command           | What it does                         |
| ----------------- | ------------------------------------ |
| `npm run dev`     | Dev server with hot reload           |
| `npm run build`   | Builds the static site into `dist/`  |
| `npm run preview` | Serves the built site locally        |
| `npm run format`  | Formats everything with Prettier     |
| `npm run lint`    | Runs ESLint                          |
| `npm run check`   | Type-checks `.astro` and `.ts` files |

## Layout

```
src/
├── assets/       images processed by Astro
├── components/   Astro components
├── layouts/      page shell
├── pages/        one file per route
├── scripts/      client-side TypeScript
└── styles/       global CSS and Tailwind theme
```

## Credits

Design by Giulia Bellocchi

## License

The source code is released under the [MIT License](LICENSE).<br>
That covers the code only. Photos, the CV, written text and the other files in `src/assets/` and `src/content/` are © Marcello Bellocchi, all rights reserved.<br><br>
You're welcome to read the code and learn from it, but please don't reuse the design as-is
