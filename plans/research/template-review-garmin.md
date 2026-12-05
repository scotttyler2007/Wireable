# Garmin template review against the installation manuals

Date: 2026-12-05. Scope: `resources/templates/garmin/*.json` (13 templates). Every template was checked against the manual its `source` names, at that same revision. Every template changed, and each went from version 1.1 to 1.2. `index.json` was not touched: run `node tools/index-templates.mjs` to pick up the new versions.

How the check was done: each manual's pin table was turned into text (`pdftotext -layout`, with the table rows rebuilt from word positions where the columns came out jumbled). A script then compared every pin's number, function text and I/O with the template. Groups, links and shields were checked by hand against the manual's functional tables, interconnect notes and wiring diagrams.

## Changes common to all templates

- **Directions (LRU-22), from each manual's I/O column.**
  - AIRCRAFT POWER inputs: `in` becomes `pwrin`.
  - Grounds the manual marks `--`: now `gnd`.
  - SWITCHED POWER OUT: `pwrout`.
  - Pins the manual marks I/O: now `bidir` (CAN-H/L, external suppression, configurable discretes, USB data, time mark, config module clock and data, serial DME lines).
  - Directions the template had left out are filled in where the manual gives them, for example `Out` on the "(GROUND)" returns of the GNS.
  - GMA 340 has no I/O column, so its directions were left alone.
- **Shields (LRU-41).** No Garmin pin table in this set has a shield or drain pin. Every manual ends the shields off the pins: at the connector backshell or shield block, at the back plate through the card-edge connector, or (GMA 340) at the rack screws. So no shield pins or shield links were added. Each template's notes and connector notes now say where its shields end.

## Per template

### g5.json, gmu-11.json, gad-13.json, gad-29.json
- **Manual:** G5 Electronic Flight Instrument Part 23 AML STC Installation Manual, 190-01112-10, Rev 29 (December 2021), Appendix A. Fetched from https://static.garmin.com/pumac/190-01112-10_29.pdf, now set as `source.url`. No Rev 30 was found.
- **Pins:** J51, J111, J131, J291 and J292 match the manual: every number, name and I/O.
- **Shields:** backshell. 3.4.5.2.2 says the CAN shield always goes to the device connector backshells. 3.4.8 and Figures 4-49 to 4-51 say the RS-232, CAN and ARINC 429 shields go to the backshell. The drawings say "terminate shield grounds to connector backshell".
- **GAD 13:**
  - The GTP 59 probe (Figure 5-2) is a shielded, twisted 3-conductor cable: white to pin 8, blue to pin 3, orange to pin 6. The 3/6 pair link became a triple (8, 3, 6).
  - The active probe's pins 5 and 4 got a pair link (Figure 5-25).
  - New sub-groups "Passive probe (GTP 59)" and "Active probe". All probe pins now sit on one side.
  - Pins 8 and 5 changed from sig `power` to `analog` (probe excitation).
  - The notes give the probe wire colors and say the probe shield goes to the backshell with 16 AWG wire.
- **GAD 29:** the heading/course group got the sub-groups AC reference (1, 2), Heading error (8, 14) and Course error (15, 20).
- **Not checked:** nothing open.

### gma-340.json
- **Manual:** GMA 340 Audio Panel Installation Manual, 190-00149-01, Rev L (June 2003), 2.5 and Table 2-1. The copy is an EAA Chapter 245 mirror; Garmin doesn't host it, so there is no `url`. No newer revision was found.
- **Pins:** all 88 match Table 2-1.
- **Fixed:**
  - **J2-26 MUSIC 2 L IN** was marked no connect and put in Unused. It is no connect only on the Dual ADF unit, so it is now a used pin in Music. Added the missing Music 2 triple (26, 27, 28).
  - **J1-36/37/38** (EXT WHITE/BLUE/AMBER LAMP; A/O/M) are the external marker lamp outputs (spec: "External lamp drive: 125 mA max each output"). They moved from Control to Marker beacon.
- **Shields:** 2.5.2 and Figure 2-2 daisy-chain the audio shields to a lug on a screw between J1 and J2 at the back of the rack. Shields are terminated at one end only. No pins.
- **Not checked:** the twisted/shielded markings on Figures B4 to B7 couldn't be read from the text copy. The links are the HI/LO-rule pairs and triples from `fill-templates.mjs`.

### gma-345.json
- **Manual:** GMA 342/345 Installation Manual, 190-01878-02, Rev 6 (July 2023). Fetched from https://static.garmin.com/pumac/190-01878-02_06.pdf, now set as `source.url`. Rev 7 isn't on Garmin's server.
- **Pins:** all 88 match Tables 4-1 and 4-2.
- **Groups, now matching the manual's functional Tables 4-3 to 4-19:**
  - New **Alert audio** group (Table 4-9 and failsafe Table 4-11), with sub-groups Alert 1 and Alert 2 / failsafe.
  - **Mic inputs** (Table 4-6), with sub-groups Pilot, Copilot and Pass 1 to Pass 4.
  - **Headsets** (Table 4-15), with sub-groups Pilot, Copilot and Passengers.
  - **Discretes** (Tables 4-17 and 4-18) replaces Control. It takes the ICS keys, COM SWAP, PLAY KEY, COM ACTIVE, PA MUTE and PA MODE SELECTED, with sub-groups Inputs and Outputs (one connector each). The J3401 pins sit outside the sub-groups.
  - Serial is renamed **RS-232** (Table 4-5).
  - The Pilot, Copilot and Passengers groups are gone.
  - Colors kept: audio green, discretes orange, RS-232 violet.
- **Shields:** shield block backshells (4.1, 3.4, 3.5; instructions 190-00313-09). Audio shields are terminated at one end only (2.10). No pins.
- **Still open:**
  - J3402-21 GROUND is in no functional table, so it is kept with Power.
  - The shared returns (J3401-43 for ALERT 3, ALERT 4 and AUX 3; J3402-14 for ALERT 2 and FAILSAFE) have no extra links, since one pin can't sit in two pairs cleanly.

### gns-430w.json, gns-530w.json
- **Manuals:**
  - 400W Series Installation Manual, 190-00356-02, Rev E (March 2008). Fetched from https://static.garmin.com/pumac/GNS430W_InstallationManual_190-00356-02_.pdf.
  - 500W Series Installation Manual, 190-00357-02, Rev E. Fetched from https://static.garmin.com/pumac/GNS530W_InstallationManual_190-00357-02_.pdf.
  - Both URLs are now set as `source.url`. Newer revisions exist (Rev G and Rev M copies are seen on third-party sites) but weren't used.
- **Pins:** all 147 match the Pin Function List (4.1.1 to 4.1.5) in function text and I/O.
- **Fixed:**
  - Function text: "500 COM/VOR/ILS AUDIO" is now "500Ω ..." as printed.
  - Directions added from the manual: the "(GROUND)" returns are Out, the OBI SYNC pins Out and SPARE ANNUNCIATE Out. The serial/parallel DME pins 20 and 21 are I/O.
- **Groups:**
  - New **OBI** group (teal, section 4.9 RMI/OBI), with sub-groups Main (P4001/P5001-43/44/45) and VOR (P4006/P5006-25/26/27). These pins came out of the indicator groups.
  - GPS SELECT and ILS/GPS APPROACH moved to Annunciators (4.5.2.1).
  - COM REMOTE RECALL moved to Discretes (switch inputs, 4.5.2.2).
  - Main indicator sub-groups: Deviation, TO/FROM, Flags, Superflags, OBS. VOR/LOC indicator sub-groups: Deviation, TO/FROM, Flags, OBS.
- **Shields:** section 3: "The card-edge connector may be used to terminate shield grounds to the back plate". No pins.
- **Still open:**
  - VLOC REMOTE TRANSFER (P4006/P5006-28) is listed under the COM/VOR/ILS audio discrete inputs but kept with the VOR/LOC pins.
  - The P4050/P5050 TAWS/I/O connector is still not in the templates.

### gtx-327.json
- **Manual:** GTX 327 Transponder Installation Manual, 190-00187-02, Rev K (January 2005). The copy is an EAA Chapter 245 mirror; there is no Garmin URL.
- **Pins:** all 25 match Table 4-1.
- **Fixed:**
  - Pin 17 EXTERNAL SUPPRESSION is `bidir` (I/O). Its sig was dropped.
  - Pin 14 is `pwrout`. Pin 15 is `pwrin`, pins 13 and 25 `gnd`.
  - The RS-232 pins are on one side, so the Port 1 sub-group isn't split.
- **Manual conflicts noted in the template:**
  - Table 4-4 puts RS-232 IN 2 at pin 19; Tables 4-1 and 4-6 put it at pin 2.
  - Table 4-5 names pin 16 XPDR SYSTEM ID PROGRAM*, but Table 4-1 and the text call it EXTERNAL STANDBY SELECT*.
  - Pin 24's direction is still left blank (Out in Table 4-1, In in Table 4-3).
  - Altitude common may go to pin 13 or 25.
- **Shields:** 3.2: the card-edge connector to the back plate. No pins.
- **Still open:** the Table 3-1 contact conflict (connector-data gap 8) is unchanged. Rev K is the only revision found.

### gtx-330.json
- **Manual:** GTX 330/330D Transponder Installation Manual, 190-00207-02, Rev K (June 2005). The copy is from a third-party site (peter2000.co.uk), not a well-known mirror; the text was checked to be the Garmin document. No URL is recorded. Rev R (November 2010) exists on ManualsLib but wasn't used.
- **Pins:** all 62 match Table 4-1.
- **Fixed:**
  - The Annunciators group is folded into Discretes, with sub-groups Inputs (Table 4-7: 12, 13, 17, 46, 47) and Outputs (Table 4-6: 19, 31).
  - Pin 31 is `bidir`.
  - Pin 47 AUDIO MUTE SELECT* is `in`. Table 4-1 gives "--" but Table 4-7 gives In; this is noted on the pin.
  - The probe's two wires got a pair link (41, 44), with "red to 41, black to 44" from 4.3 in the pin notes.
  - Power directions set. The RS-232 pins are on one side.
- **Shields:** 3.2: the card-edge connector to the back plate. No pins.

### gtx-335.json, gtx-345.json
- **Manual:** GTX 3X5 Transponder TSO Installation Manual, 190-01499-02, Rev 25 (October 2024), 5.2 and 5.3. The copy is a dealer mirror (flightstore.com.au). Garmin's own URL (`190-01499-02_25.pdf`) returned 404, so there is no `url`.
- **Pins:** all of Tables 5-1 and 5-2 match.
- **Fixed:**
  - Directions:
    - The I/O pins are `bidir`: 1, 2, 4, 15, 16, 18, 22, 24, 26, and on the GTX 345, P3252-13 and -14.
    - Power and grounds set: 21, 42, 60, 61 and 62 are `pwrin`, 39 is `pwrout`, and 20 and 41 are `gnd`. Pin 20's note says Table 5-1 lists it as I while Table 5-3 gives "--".
  - EXTERNAL SUPPRESSION moved to its own **Suppression bus** group (5.9, Table 5-13), orange.
  - Leads from the maker's harnesses:
    - Config module, Table 5-17: WHT 1, YEL 22, RED 43, BLK 23.
    - USB cable, Figure D-6: RED 44, GRN 2, WHT 24, BLK 45.
  - The temperature probe got a pair link (25, 3), with "positive to 25, negative to 3" from 5.10.
  - GTX 335: the RS-232 OUT pins were on the other side from their sub-group's IN and GND pins. They are now on one side.
- **Shields:** 4.1: "The shield grounds terminate to the connector backshells" (shield block 117-00147-01/-00, Figure 4-2). No pins.

### config-module.json
- **Manual:** GTN 6XX/7XX Part 23 AML STC System Maintenance Manual, 190-01007-A1, Rev 5, pages 6-10 and 6-11 (Tables 6-2 and 6-3). Read on ManualsLib, a mirror, so there is no `url`. Garmin hosts Rev 12 (static.garmin.com/pumac/190-01007-a1_12.pdf), but it was over the fetch size limit and wasn't read.
- **Changed:**
  - The color pairing is now confirmed independently by the GTX 3X5 manual, Table 5-17 and Figure D-6: red Vcc, black ground, yellow data, white clock. The "check before relying on it" caveat was replaced.
  - Added a `flying` connector "Leads" (4 contacts named RED, BLK, YEL, WHT), crimp 336-00021-00. Table 6-3 calls it "Pin Contact, Crimp, #22D", and the harness is 325-00122-00.
- **Still open:** the GTX 3X5 manual's Table 4-2 prints the same kit's contact as a *socket*, 336-00021-01 (connector-data gap 11). The GTN manual says pin 336-00021-00. The two Garmin documents disagree, and this is recorded in the template notes.

## Manuals not found

None: every template's source manual was found at the template's revision. Only the GMA 345, G5 family and GNS 400W/500W manuals are hosted by Garmin itself. The rest came from mirrors, as noted above.
