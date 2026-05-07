import { makeWASocket, useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import readline from 'readline'
import pino from 'pino'

const logger = pino({ level: 'silent' })

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const question = (text) => new Promise((resolve) => rl.question(text, resolve))

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_session')

  const sock = makeWASocket({
    logger,
    auth: state,
    printQRInTerminal: false
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update
    
    if (connection === 'connecting') {
      console.log('Connexion en cours...')
    } else if (connection === 'open') {
      console.log('✅ Bot connecté !')
      console.log('Utilise la commande .menu sur WhatsApp')
    } else if (connection === 'close') {
      const shouldReconnect = (lastDisconnect?.error instanceof Boom) && lastDisconnect.error.output.statusCode !== DisconnectReason.loggedOut
      console.log('Connexion fermée, reconnexion...', shouldReconnect ? 'oui' : 'non')
      if (shouldReconnect) startBot()
      else process.exit(1)
    }
  })

  // Détection du code d'appairage
  sock.ev.on('messaging-history.set', async () => {
    if (!sock.authState.creds.registered) {
      const phoneNumber = await question('Entre ton numéro (sans +) : ')
      const code = await sock.requestPairingCode(phoneNumber)
      console.log('Code d\'appairage :', code)
    }
  })

  // Gestion des messages
  sock.ev.on('messages.upsert', async (m) => {
    const msg = m.messages[0]
    if (!msg.message || msg.key.fromMe) return
    
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || ''
    const sender = msg.key.remoteJid
    const prefix = '.'

    if (text === prefix + 'ping') {
      await sock.sendMessage(sender, { text: '🏓 Pong ! Bot opérationnel.' })
    } else if (text === prefix + 'menu') {
      const menuText = `
╭━━━━━━━━━━━━━━━⟐
│  *MON BOT WHATSAPP*
│  Version 1.0
├━━━━━━━━━━━━━━━⟐
│
│  📌 *COMMANDES*
│  .menu → Ce menu
│  .ping  → Test de réponse
│  .info  → Informations
│
╰━━━━━━━━━━━━━━━⟐
│ Bot hébergé sur Render 24h/24
╰━━━━━━━━━━━━━━━━━━━━⟐
      `.trim()
      await sock.sendMessage(sender, { text: menuText })
    } else if (text === prefix + 'info') {
      const uptime = process.uptime()
      const h = Math.floor(uptime / 3600)
      const m = Math.floor((uptime % 3600) / 60)
      const s = Math.floor(uptime % 60)
      await sock.sendMessage(sender, { text: `⏱️ Uptime : ${h}h ${m}m ${s}s\n💻 Node.js : ${process.version}\n🟢 Statut : En ligne` })
    }
  })
}

startBot().catch(e => {
  console.error('Erreur :', e)
  process.exit(1)
})
