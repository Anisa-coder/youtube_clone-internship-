Video platform frontend. It connects to the Express backend through Google session cookies and the `/api` routes.

## Getting Started

First, run the development server:

Start the backend on `http://localhost:5000` and use its configured Google OAuth and MongoDB connection. Copy `.env.example` to `.env.local` if the backend URL differs from the default. Set the backend `FRONTEND_URL` to `http://localhost:3000`. Open both apps using `localhost` so their session cookies work together.

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Video player keyboard shortcuts

Click the player or use Tab to focus it. Shortcuts apply to the focused player. Sliders and dropdowns retain their native keyboard controls.

| Key | Action |
| --- | --- |
| Space or K | Play or pause |
| Left / Right arrow | Seek backward / forward 10 seconds |
| Shift + Left / Right arrow | Seek backward / forward 30 seconds |
| Up / Down arrow | Raise / lower volume by 10 percentage points |
| M | Mute or unmute the player |
| C | Toggle captions when available |
| F | Toggle fullscreen |
| T | Toggle theater mode |
| P | Toggle Picture-in-Picture when supported |
| N | Play the next video when available |
| `.` or `>` | Increase playback speed |
| `,` or `<` | Decrease playback speed |
| Escape | Exit theater mode or fullscreen |

Some browsers reserve Ctrl+M for muting the entire tab. Use M or the speaker button for player mute. Ctrl+M also works in the focused player when the browser delivers it to the page.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
