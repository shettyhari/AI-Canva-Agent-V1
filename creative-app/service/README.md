# Python service

Runs the steps that need Python: PPTX export and image import (text reading and removal).
The web app calls it over HTTPS when `PY_SERVICE_URL` is set.

## Deploy (Railway, Render, or any Docker host)

1. Create a new service from this repository's `creative-app` folder.
2. Dockerfile path: `service/Dockerfile`. Build context: `creative-app`.
3. Set the environment variable `PY_SERVICE_TOKEN` to a long random value:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
4. Deploy. The platform sets `PORT`. Check `https://<service>/health` returns `ok`.

## Connect the web app (Vercel)

Add to the Vercel project's environment variables:

- `PY_SERVICE_URL` = the service's public address, e.g. `https://acanva-python.example.app`
- `PY_SERVICE_TOKEN` = the same value as on the service

## Run locally

    set PY_SERVICE_TOKEN=change-me
    python service/server.py
