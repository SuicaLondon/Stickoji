import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import type { OpenAPIHono } from '@hono/zod-openapi'

const require = createRequire(import.meta.url)
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Stickoji API</title>
<link rel="stylesheet" href="./swagger-ui.css"></head><body><div id="swagger"></div>
<script src="./swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:'./openapi.json',dom_id:'#swagger',validatorUrl:null})</script></body></html>`

const swaggerAssets = {
  'swagger-ui.css': 'text/css',
  'swagger-ui-bundle.js': 'text/javascript',
}

export function registerDocumentation(app: OpenAPIHono, hosted: boolean) {
  app.get('/docs', (c) => c.html(page))
  for (const [file, contentType] of Object.entries(swaggerAssets)) {
    app.get('/' + file, async (c) => {
      const bytes = await readFile(require.resolve('swagger-ui-dist/' + file))
      return c.body(new Uint8Array(bytes), 200, { 'Content-Type': contentType })
    })
  }
  app.doc31('/openapi.json', {
    openapi: '3.1.0',
    ...(hosted && { servers: [{ url: '/api' }] }),
    info: { title: 'Stickoji local API', version: '1.0.0' },
  })
}
