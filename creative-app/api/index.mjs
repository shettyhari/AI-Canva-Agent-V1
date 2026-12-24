// Vercel entry point. Every request is passed to the same app as the local server.
// Vercel project settings: Root Directory = creative-app. Environment variables: DATABASE_URL, MASTER_KEY.
import { createApp } from "../server.mjs";

const app = createApp();

export default async function handler(req, res) {
  await app.ready();
  app.emit("request", req, res);
}
