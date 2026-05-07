import express from 'express'
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import pino from 'pino'

const app = express()
const PORT = process.env.PORT || 3000
const logger = pino({ level: 'silent' })

// Page d'accueil pour le ping UptimeRobot/Cron-job
app.get('/', (req, res) => {
  res.send('Bot WhatsApp en ligne ✅')
})

app.listen(PORT, () => {
  console.log(`Serveur web sur le port ${PORT}`)
})

// Stocke le code d'appairage pour l'afficher dans les logs
let pairingCode = null

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_session')
  const { version, isLatest } = await fetchLatestBaileysVersion()

  console.log(`Version Baileys : ${version.join('.')} - Dernière : ${isLatest}`)

  const sock = makeWASocket({
    logger,
    auth: state,
    printQRInTerminal: true,
    version
  })

  // Affiche le QR code dans les logs si nécessaire
  sock.ev.on('qr', (qr) => {
    console.log('QR Code reçu, scanne-le avec WhatsApp :')
    console.log(qr)
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update
    
    if (qr) {
      console.log('QR Code mis à jour dans les logs ci-dessus')
    }

    if (connection === 'connecting') {
      console.log('🔄 Connexion en cours...')
    } else if (connection === 'open') {
      console.log('✅ Bot connecté avec succès !')
      console.log('📱 Ton bot est en ligne 24h/24')
      pairingCode = null
    } else if (connection === 'close') {
      const shouldReconnect = (lastDisconnect?.error instanceof Boom) && 
        lastDisconnect.error.output.statusCode !== DisconnectReason.loggedOut
      
      console.log('❌ Connexion fermée')
      
      if (lastDisconnect?.error?.output?.statusCode === 403) {
        console.log('Session expirée, supprime auth_session et redémarre')
      }

      if (shouldReconnect) {
        console.log('🔄 Reconnexion dans 3 secondes...')
        await new Promise(resolve => setTimeout(resolve, 3000))
        startBot()
      }
    }
  })

  // Appairage par code à 8 chiffres
  if (!sock.authState.creds.registered) {
    // Numéro de téléphone dans une variable d'environnement
    const phoneNumber = process.env.PHONE_NUMBER
    
    if (phoneNumber) {
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(phoneNumber)
          console.log('🔑 CODE D\'APPAIRAGE : ' + code)
          console.log('⚠️  Ce code expire dans 60 secondes')
          console.log('👉  Sur WhatsApp : Appareils liés > Connecter un appareil > Appairage avec numéro')
          pairingCode = code
        } catch (e) {
          console.log('Erreur appairage :', e.message)
          console.log('QR Code généré à la place, regarde les logs pour le scanner')
        }
      }, 5000)
    } else {
      console.log('⚠️  PHONE_NUMBER non défini dans les variables d\'environnement')
      console.log('👉  Va dans Render > Settings > Environment > Add Variable')
      console.log('👉  KEY = PHONE_NUMBER, VALUE = ton numéro sans + (ex: 33612345678)')
      console.log('📷  Un QR code sera aussi affiché dans les logs')
    }
  }

  // Gestion des messages
  sock.ev.on('messages.upsert', async (m) => {
    const msg = m.messages[0]
    if (!msg.message || msg.key.fromMe) return
    
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || ''
    const sender = msg.key.remoteJid
    const prefix = '.'

    console.log(`📩 Message reçu de ${sender} : ${text}`)

    if (text === prefix + 'ping') {
      await sock.sendMessage(sender, { text: '🏓 Pong ! Bot opérationnel 24h/24.' })
      console.log('✅ Réponse ping envoyée')
    } else if (text === prefix + 'menu') {
      const menuText = `
╭━━━━━━━━━━━━━━━⟐
│  *MON BOT WHATSAPP*
│  Version 1.0 • Render
├━━━━━━━━━━━━━━━⟐
│
│  📌 *COMMANDES*
│  .menu → Ce menu
│  .ping  → Test de réponse
│  .info  → Infos du bot
│
╰━━━━━━━━━━━━━━━⟐
│ Hébergé 24h/24 sur Render
╰━━━━━━━━━━━━━━━━━━━━⟐
      `.trim()
      await sock.sendMessage(sender, { text: menuText })
      console.log('✅ Menu envoyé')
    } else if (text === prefix + 'info') {
      const uptime = process.uptime()
      const h = Math.floor(uptime / 3600)
      const m = Math.floor((uptime % 3600) / 60)
      const s = Math.floor(uptime % 60)
      await sock.sendMessage(sender, { text: `⏱️ Uptime : ${h}h ${m}m ${s}s\n💻 Node.js : ${process.version}\n🟢 Statut : En ligne\n☁️  Hébergeur : Render` })
      console.log('✅ Info envoyée')
    }
  })
}

startBot().catch(e => {
  console.error('Erreur fatale :', e)
  process.exit(1)
})
