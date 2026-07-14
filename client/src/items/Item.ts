import Phaser from 'phaser'
import { ItemType } from '../../../types/Items'

export default class Item extends Phaser.Physics.Arcade.Sprite {
  private dialogBox!: Phaser.GameObjects.Container
  private statusBox!: Phaser.GameObjects.Container
  itemType!: ItemType

  constructor(scene: Phaser.Scene, x: number, y: number, texture: string, frame?: string | number) {
    super(scene, x, y, texture, frame)

    // add dialogBox and statusBox containers on top of everything which we can add text in later
    this.dialogBox = this.scene.add.container().setDepth(10000)
    this.statusBox = this.scene.add.container().setDepth(10000)
  }

  // add texts into dialog box container (modern dark pill with accent outline)
  setDialogBox(text: string) {
    const innerText = this.scene.add
      .text(0, 0, text)
      .setFontFamily('Arial, sans-serif')
      .setFontSize(12)
      .setColor('#ffffff')

    const padX = 9
    const padY = 5
    const dialogBoxWidth = innerText.width + padX * 2
    const dialogBoxHeight = innerText.height + padY * 2
    const dialogBoxX = this.x - dialogBoxWidth * 0.5
    const dialogBoxY = this.y + this.height * 0.5

    this.dialogBox.add(
      this.scene.add
        .graphics()
        .fillStyle(0x11131a, 0.85)
        .fillRoundedRect(dialogBoxX, dialogBoxY, dialogBoxWidth, dialogBoxHeight, 8)
        .lineStyle(1, 0x5b8def, 0.7)
        .strokeRoundedRect(dialogBoxX, dialogBoxY, dialogBoxWidth, dialogBoxHeight, 8)
    )
    this.dialogBox.add(innerText.setPosition(dialogBoxX + padX, dialogBoxY + padY))
  }

  // remove everything in the dialog box container
  clearDialogBox() {
    this.dialogBox.removeAll(true)
  }

  // add text into status box container (matches the dialog pill styling)
  setStatusBox(text: string) {
    const innerText = this.scene.add
      .text(0, 0, text)
      .setFontFamily('Arial, sans-serif')
      .setFontSize(12)
      .setColor('#ffffff')

    const padX = 9
    const padY = 5
    const statusBoxWidth = innerText.width + padX * 2
    const statusBoxHeight = innerText.height + padY * 2
    const statusBoxX = this.x - statusBoxWidth * 0.5
    const statusBoxY = this.y - this.height * 0.25
    this.statusBox.add(
      this.scene.add
        .graphics()
        .fillStyle(0x11131a, 0.85)
        .fillRoundedRect(statusBoxX, statusBoxY, statusBoxWidth, statusBoxHeight, 8)
        .lineStyle(1, 0x2bac76, 0.7)
        .strokeRoundedRect(statusBoxX, statusBoxY, statusBoxWidth, statusBoxHeight, 8)
    )
    this.statusBox.add(innerText.setPosition(statusBoxX + padX, statusBoxY + padY))
  }

  // remove everything in the status box container
  clearStatusBox() {
    this.statusBox.removeAll(true)
  }
}
