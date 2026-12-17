const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

// GPU haute performance (RTX, pas l'iGPU), plus le décrochage vsync pour
// mesurer la marge réelle et non un plafond à 60 fps.
app.commandLine.appendSwitch('force-high-performance-gpu')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('disable-gpu-vsync')
app.commandLine.appendSwitch('disable-frame-rate-limit')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const ROOT = __dirname
const OUT = path.join(ROOT, 'out')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

// Petit serveur statique local : les modules ES et l'importmap exigent http://
// (file:// est refusé par Chromium pour les imports de modules).
function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
        const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '')
        const file = path.resolve(ROOT, rel)
        if (!file.startsWith(ROOT + path.sep) && file !== ROOT) {
          res.writeHead(403)
          res.end('Forbidden')
          return
        }
        fs.readFile(file, (err, data) => {
          if (err) {
            res.writeHead(404)
            res.end('Not found')
            return
          }
          res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
          res.end(data)
        })
      } catch {
        res.writeHead(400)
        res.end('Bad request')
      }
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

let win = null
let captured = false

async function shot(name) {
  if (!win || win.isDestroyed()) return
  try {
    const img = await win.webContents.capturePage()
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, name), img.toPNG())
  } catch (err) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'capture-error.txt'), String(err))
  }
}

function queryFromArgs() {
  const raw = process.argv[2] || process.env.BENCH_QUERY || ''
  if (!raw) return ''
  return raw.startsWith('?') ? raw : `?${raw}`
}

app.whenReady().then(async () => {
  const server = await startServer()
  const { port } = server.address()
  const URL = `http://127.0.0.1:${port}/${queryFromArgs()}`

  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    backgroundColor: '#0b1016',
    title: 'Terrain — banc de mesure',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.loadURL(URL)
  win.focus()

  const poll = setInterval(async () => {
    if (!win || win.isDestroyed() || captured) return
    const title = win.webContents.getTitle()
    if (title.startsWith('BENCH MANUAL')) {
      captured = true
      clearInterval(poll)
      return
    }
    if (title.startsWith('BENCH DONE')) {
      captured = true
      clearInterval(poll)
      await new Promise((r) => setTimeout(r, 1200))
      await shot('bench-result.png')
      fs.writeFileSync(path.join(OUT, 'bench-done.txt'), new Date().toISOString())
    }
  }, 500)

  // Filet de sécurité : si la page ne conclut pas, on garde une preuve.
  setTimeout(async () => {
    if (captured) return
    captured = true
    clearInterval(poll)
    await shot('bench-timeout.png')
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'bench-timeout.txt'), new Date().toISOString())
  }, 240000)

  app.on('before-quit', () => {
    clearInterval(poll)
    server.close()
  })
})

app.on('window-all-closed', () => app.quit())
