// Access the running Phaser 'game' scene so React UI can drive in-world actions.
export function gameScene(): any {
  return (window as any).game?.scene?.getScene?.('game')
}
