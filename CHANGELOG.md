# Change Log

## 0.3.0 (Fab21 fork)

- Ports over the network by RFC 2217 (`rfc2217://host:port`) wherever a serial port is named:
  the debug channel, the device console, the firmware update check. A 0xFF byte doubled on the
  wire, telnet commands kept out of the data, the baud rate asked as RFC 2217 does. Test:
  `node test/rfc2217_test.js`.
- Settings `micropython-debugger.debugPort` and `micropython-debugger.replPort`: the ports taken
  in place of the USB discovery, for every command.
- No firmware update offered for a board reached by `rfc2217://`: its update goes through a
  UF2 drive or a loader on this computer's USB.
- Published as `fab21.micropython-debugger`, apart from GHI's.

## 0.2.2

- Added UART transport for the debug protocol (original ESP32 boards through
  CP2102 / CH340 / CH9102 / FT232 USB-to-serial bridges).
- Added support for STM32C071 (24 KB RAM / 128 KB flash) with USB DFU firmware
  flashing.

## 0.2.1

- README updates.

## 0.2.0

- Initial release.
