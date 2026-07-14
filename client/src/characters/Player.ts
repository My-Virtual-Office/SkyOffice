import Phaser from 'phaser'
import { PlayerBehavior } from '../../../types/PlayerBehavior'
import { statusColor } from '../utils/status'
/**
 * shifting distance for sitting animation
 * format: direction: [xShift, yShift, depthShift]
 */
export const sittingShiftData = {
  up: [0, 3, -10],
  down: [0, 3, 1],
  left: [0, -8, 10],
  right: [0, -8, 10],
}

export default class Player extends Phaser.Physics.Arcade.Sprite {
  playerId: string
  playerTexture: string
  playerBehavior = PlayerBehavior.IDLE
  readyToConnect = false
  videoConnected = false
  playerName: Phaser.GameObjects.Text
  playerContainer: Phaser.GameObjects.Container
  // soft ground shadow that grounds the sprite (gives a sense of depth)
  protected shadow?: Phaser.GameObjects.Ellipse
  // colored presence ring at the feet reflecting the player's status
  protected statusRing?: Phaser.GameObjects.Ellipse
  // floating custom-status label above the head ("🍔 lunch", etc.)
  protected statusLabel?: Phaser.GameObjects.Text
  private statusEmojiVal = ''
  private statusTextVal = ''
  private playerDialogBubble: Phaser.GameObjects.Container
  private timeoutID?: number

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    texture: string,
    id: string,
    frame?: string | number
  ) {
    super(scene, x, y, texture, frame)

    this.playerId = id
    this.playerTexture = texture
    this.setDepth(this.y)

    this.anims.play(`${this.playerTexture}_idle_down`, true)

    // ground shadow (rendered just beneath the sprite)
    this.shadow = scene.add.ellipse(x, y + 18, 30, 12, 0x000000, 0.22)
    this.shadow.setDepth(this.y - 1)

    // soft status "aura" under the feet (a gentle floor glow, not a hard ring)
    this.statusRing = scene.add.ellipse(x, y + 22, 34, 13, statusColor('ACTIVE'), 0.3)
    this.statusRing.setStrokeStyle(1.5, statusColor('ACTIVE'), 0.6)
    this.statusRing.setDepth(this.y - 1)

    this.playerContainer = this.scene.add.container(this.x, this.y - 30).setDepth(5000)

    // add dialogBubble to playerContainer
    this.playerDialogBubble = this.scene.add.container(0, 0).setDepth(5000)
    this.playerContainer.add(this.playerDialogBubble)

    // Nameplate: white text on a dark rounded pill for legibility over any floor.
    this.playerName = this.scene.add
      .text(0, 0, '')
      .setFontFamily('Arial, sans-serif')
      .setFontSize(12)
      .setFontStyle('bold')
      .setColor('#ffffff')
      .setPadding(7, 3, 7, 4)
      .setBackgroundColor('rgba(17,19,26,0.72)')
      .setOrigin(0.5)
    this.playerContainer.add(this.playerName)

    // Floating custom-status label (hidden until a status is set).
    this.statusLabel = this.scene.add
      .text(0, -18, '')
      .setFontFamily('Arial, sans-serif')
      .setFontSize(11)
      .setColor('#ffffff')
      .setPadding(6, 2, 6, 3)
      .setBackgroundColor('rgba(72,58,110,0.9)')
      .setOrigin(0.5)
      .setVisible(false)
    this.playerContainer.add(this.statusLabel)

    this.scene.physics.world.enable(this.playerContainer)
    const playContainerBody = this.playerContainer.body as Phaser.Physics.Arcade.Body
    const collisionScale = [0.5, 0.2]
    playContainerBody
      .setSize(this.width * collisionScale[0], this.height * collisionScale[1])
      .setOffset(-8, this.height * (1 - collisionScale[1]) + 6)
  }

  updateDialogBubble(content: string) {
    this.clearDialogBubble()

    // preprocessing for dialog bubble text (maximum 70 characters)
    const dialogBubbleText = content.length <= 70 ? content : content.substring(0, 70).concat('...')

    const innerText = this.scene.add
      .text(0, 0, dialogBubbleText, { wordWrap: { width: 165, useAdvancedWrap: true } })
      .setFontFamily('Arial')
      .setFontSize(12)
      .setColor('#000000')
      .setOrigin(0.5)

    // set dialogBox slightly larger than the text in it
    const innerTextHeight = innerText.height
    const innerTextWidth = innerText.width

    innerText.setY(-innerTextHeight / 2 - this.playerName.height / 2)
    const dialogBoxWidth = innerTextWidth + 10
    const dialogBoxHeight = innerTextHeight + 3
    const dialogBoxX = innerText.x - innerTextWidth / 2 - 5
    const dialogBoxY = innerText.y - innerTextHeight / 2 - 2

    this.playerDialogBubble.add(
      this.scene.add
        .graphics()
        .fillStyle(0xffffff, 1)
        .fillRoundedRect(dialogBoxX, dialogBoxY, dialogBoxWidth, dialogBoxHeight, 3)
        .lineStyle(1, 0x000000, 1)
        .strokeRoundedRect(dialogBoxX, dialogBoxY, dialogBoxWidth, dialogBoxHeight, 3)
    )
    this.playerDialogBubble.add(innerText)

    // After 6 seconds, clear the dialog bubble
    this.timeoutID = window.setTimeout(() => {
      this.clearDialogBubble()
    }, 6000)
  }

  private clearDialogBubble() {
    clearTimeout(this.timeoutID)
    this.playerDialogBubble.removeAll(true)
  }

  // Update the presence ring colour from a status string.
  setStatusColor(status?: string) {
    this.statusRing?.setFillStyle(statusColor(status), 0.3)
    this.statusRing?.setStrokeStyle(1.5, statusColor(status), 0.6)
  }

  setStatusEmoji(emoji?: string) {
    this.statusEmojiVal = emoji || ''
    this.refreshStatusLabel()
  }

  setStatusText(text?: string) {
    this.statusTextVal = text || ''
    this.refreshStatusLabel()
  }

  setCustomStatus(emoji?: string, text?: string) {
    this.statusEmojiVal = emoji || ''
    this.statusTextVal = text || ''
    this.refreshStatusLabel()
  }

  // Floating emote that rises and fades above the head.
  showEmote(emoji: string) {
    const e = this.scene.add
      .text(this.x, this.y - 44, emoji, { fontSize: '24px' })
      .setOrigin(0.5)
      .setDepth(6000)
    this.scene.tweens.add({
      targets: e,
      y: this.y - 86,
      alpha: 0,
      duration: 1800,
      ease: 'Cubic.easeOut',
      onComplete: () => e.destroy(),
    })
  }

  private refreshStatusLabel() {
    if (!this.statusLabel) return
    const content = `${this.statusEmojiVal} ${this.statusTextVal}`.trim()
    if (!content) {
      this.statusLabel.setVisible(false)
      return
    }
    this.statusLabel.setText(content).setVisible(true)
    this.statusLabel.setY(-this.playerName.height / 2 - this.statusLabel.height / 2 - 3)
  }

  // Keep the ground shadow + status ring glued under the feet every frame. OtherPlayer
  // overrides preUpdate but calls super.preUpdate, so both player types run this.
  preUpdate(t: number, dt: number) {
    super.preUpdate(t, dt)
    if (this.shadow) {
      this.shadow.setPosition(this.x, this.y + 18)
      this.shadow.setDepth(this.y - 1)
    }
    if (this.statusRing) {
      this.statusRing.setPosition(this.x, this.y + 22)
      this.statusRing.setDepth(this.y - 1)
    }
  }

  destroy(fromScene?: boolean) {
    clearTimeout(this.timeoutID) // don't let a pending dialog-bubble timer fire after teardown
    this.shadow?.destroy()
    this.statusRing?.destroy()
    super.destroy(fromScene)
  }
}
