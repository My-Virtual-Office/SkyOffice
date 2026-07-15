import React from 'react'
import styled from 'styled-components'

import { useAppSelector } from './hooks'

import JoiningScreen from './components/JoiningScreen'
import ComputerDialog from './components/ComputerDialog'
import WhiteboardDialog from './components/WhiteboardDialog'
import VideoConnectionDialog from './components/VideoConnectionDialog'
import Chat from './components/Chat'
import HelperButtonGroup from './components/HelperButtonGroup'
import MobileVirtualJoystick from './components/MobileVirtualJoystick'
import OfficeHUD from './components/OfficeHUD'
import Roster from './components/Roster'
import EmoteBar from './components/EmoteBar'
import PresenceToasts from './components/PresenceToasts'
import SpotlightBanner from './components/SpotlightBanner'
import RoomBanner from './components/RoomBanner'
import ProximityVideo from './components/ProximityVideo'
import KnockToasts from './components/KnockToasts'
import BackgroundMusic from './components/BackgroundMusic'

const Backdrop = styled.div`
  position: absolute;
  height: 100%;
  width: 100%;
`

function App() {
  const loggedIn = useAppSelector((state) => state.user.loggedIn)
  const computerDialogOpen = useAppSelector((state) => state.computer.computerDialogOpen)
  const whiteboardDialogOpen = useAppSelector((state) => state.whiteboard.whiteboardDialogOpen)
  const videoConnected = useAppSelector((state) => state.user.videoConnected)

  let ui: JSX.Element
  if (loggedIn) {
    if (computerDialogOpen) {
      /* Render ComputerDialog if user is using a computer. */
      ui = <ComputerDialog />
    } else if (whiteboardDialogOpen) {
      /* Render WhiteboardDialog if user is using a whiteboard. */
      ui = <WhiteboardDialog />
    } else {
      ui = (
        /* Render Chat or VideoConnectionDialog if no dialogs are opened. */
        <>
          <OfficeHUD />
          <ProximityVideo />
          <Roster />
          <EmoteBar />
          <PresenceToasts />
          <SpotlightBanner />
          <RoomBanner />
          <KnockToasts />
          <BackgroundMusic />
          <Chat />
          {/* No webcam opt-in dialog: it drove the retired PeerJS path, and leaving it up would
              hold the camera for a call that never happens. Agora asks for mic/camera itself the
              first time you walk into range of someone. */}
          <MobileVirtualJoystick />
        </>
      )
    }
  } else {
    /* Not yet in-game: auto-join the workspace from the URL token (no room picker / login). */
    ui = <JoiningScreen />
  }

  return (
    <Backdrop>
      {ui}
      {/* Render HelperButtonGroup if no dialogs are opened. */}
      {!computerDialogOpen && !whiteboardDialogOpen && <HelperButtonGroup />}
    </Backdrop>
  )
}

export default App
