const { app, BrowserWindow } = require('electron')

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { webSecurity: false },
  })
  await win.loadURL(
    'data:text/html,<!DOCTYPE html><div id="d">x</div><style id="s">body{}</style>'
  )
  const result = await win.webContents.executeJavaScript(`({
    div: getComputedStyle(document.getElementById('d')).display,
    style: getComputedStyle(document.getElementById('s')).display,
    head: getComputedStyle(document.head).display,
    margin: getComputedStyle(document.body).margin
  })`)
  console.log(JSON.stringify(result))
  app.exit(0)
})
