# Equipment templates

Black-box templates for avionics LRUs common in general-aviation aircraft live in `resources/templates/<maker>/`. A template is only added when its pinout has been read from a real installation manual. The manual, revision and section are recorded in each template's `notes`. A wrong pin in a template becomes a wrong pin in every drawing built from it, so units without a readable source are listed under **Documents needed** instead of being guessed.

After adding or changing a template, run `node tools/index-templates.mjs` from the repo root.

**Where things stand (December 2026).** 49 templates, all format 3, at versions 1.1 to 1.5. Since this plan was first written:

- **Garmin, reviewed (v1.2+):** all 13 Garmin templates were checked pin by pin against their source manuals on 2026-12-05: directions from the I/O columns, groups and sub-groups from the functional sections, harness lead colors, shield termination notes and source URLs. The findings and what's still open are in `plans/research/template-review-garmin.md`.
- **A group sits in one connector (REV-189):** a group that spanned two connectors is split into one group per connector, in the app and in 12 templates. Group colors are unique within each connector (REV-160, REV-166).
- **S-TEC 55X:** P1 and P2 are DD-50 connectors with every contact (REV-171), so the template is no longer "pins drawn only" for its contact list, though only the drawn pins have functions.
- **In the app:** a placed template is a linked LRU, locked to its template's pins (**Unlock the template**, or **Edit template** in place and save a new version). **Compare with template** lists and takes differences, **Checks** flags an LRU that differs from its template (LRU-85) or whose template has a newer version (REV-174), and **Save as template** puts a box in My templates. Connector types with a standard face (D-subs and others) draw in connector face views.

All templates are format 3 (converted from format 2 by `tools/upgrade-templates-3.mjs`). Each connector has its type, gender and contact count, and the mating plug, crimp contact and backshell part numbers where `plans/research/connector-data.md` found them in the manual (none were guessed; the sample LRU and the config module have none). Every contact exists: the conversion adds any contact a template doesn't list as an unused pin in the hidden `Unused` group (all of today's templates already listed every contact, so none were added). A pin's harness color is now `lead`.

**Rule-assigned, not from the manuals:** each pin's signal type (`sig`), its state (spare, reserved, no connect, configurable) and the sub-groups (RS-232 ports, ARINC 429 and Ethernet channels, SkyView serial ports) were assigned by rules on the function text and group name in `tools/upgrade-templates-3.mjs`. Only clear cases were assigned; the rest are left unset. Sub-groups were only made where the pins were already listed together, so no template's drawn pin order changed (the SkyView network pins on the ADAHRS and servo were left without sub-groups for that reason). Check these against the manual when a template is next revised.

As in format 2, each pin has a connector and a functional group (power, lighting, main indicator, RS-232, ARINC 429...), and spare, reserved and no-connect pins sit in a hidden `Unused` group. The groups were assigned by rules on the function text (`tools/group-templates.py`), not read from the manuals' interconnect drawings. They're a starting layout: compare them with the manual's interconnect appendix when a template is next revised.

`tools/fill-templates.mjs` (version 1.1 of each template) added the structured `source` (title, document, revision, table or figure, read from each template's notes; none for the made-up sample), a color for every group by its function (the table is in `resources/templates/README.md`), and links: twisted pairs and stereo triples and RS-232 TX/RX complements, **found by rules on the function text**, only where each pin has exactly one partner in its group. No template has a shield or drain pin, so there are no shield links. It also renamed the G5's and GMU 11's "Config module" group (it held only UNIT ID, a strap input) to "Discretes", and took the crimp contact and gender off the GTX 327's P3271, which its manual contradicts.

## Templates created

Confidence: **full** means every pin of the included connectors was transcribed from the source. **Partial** means some connectors or pins were left out (see the template's notes).

| Maker | Model | File | Source document | Confidence |
|---|---|---|---|---|
| ACK Technologies | A-30 altitude encoder (Mod 5+) | `ack/a-30.json` | A-30 Operation and Installation Manual, A30M Rev 06 (2/11/2015), Section 3, Figure 3 | Full |
| ACK Technologies | E-04 ELT | `ack/e-04.json` | E-04 ELT Installation/Operation Manual, E04M Rev 1.6 (02/22/2012), Section 6 | Partial: GPS/power mini-DIN only; RJ-11 remote cable has no pin list |
| Bendix/King | KX 155A | `bendix-king/kx-155a.json` | KX 155A/165A Installation Manual, 006-10542-0003 Rev 3 (May 2000), Figures 2-7, 2-8 | Full (P155A1, P155A2) |
| Bendix/King | KX 165A | `bendix-king/kx-165a.json` | Same manual, Figures 2-7, 2-9 | Full (P165A1, P165A2) |
| Dynon | SkyView HDX display (certified) | `dynon/skyview-hdx-display.json` | SkyView HDX System Installation Manual 103261-000 Rev P (9/5/2023), 31.6.2 Table 72 | Partial: D37 only (network D9s use the SV-NET pinout; USB/RJ45/OAT/battery not tabulated) |
| Dynon | SV-ADAHRS-200/201 | `dynon/sv-adahrs-200.json` | Same manual, 31.6.4 Table 73, Section 9.2 | Full (network D9) |
| Dynon | SkyView servo SV32/SV42 (SV-NET-SERVO) | `dynon/sv-net-servo.json` | Same manual, 31.6.1 Table 71 | Full |
| Dynon | SV-EMS-220 | `dynon/sv-ems-220.json` | Same manual, 31.6.5 Tables 74, 75 | Partial: network D9 not included |
| Dynon | SV-XPNDR-261 | `dynon/sv-xpndr-261.json` | Same manual, 31.6.8 Table 78 | Full |
| Dynon | SV-ADSB-472 | `dynon/sv-adsb-472.json` | Same manual, 31.6.7 Table 77 | Full |
| Dynon | SV-ARINC-429 | `dynon/sv-arinc-429.json` | Same manual, 31.6.6 Table 76 | Partial: network D9 not included |
| Dynon | SV-AP-PANEL | `dynon/sv-ap-panel.json` | Same manual, 31.6.9 Table 79 | Partial: trim D15 only |
| Garmin | GTX 345 | `garmin/gtx-345.json` | GTX 3X5 TSO Installation Manual 190-01499-02 Rev 25 (Oct 2024), Tables 5-1, 5-2 | Full |
| Garmin | GTX 335 (also 335R, 325) | `garmin/gtx-335.json` | Same manual, Table 5-1 | Full |
| Garmin | GTX 330 | `garmin/gtx-330.json` | GTX 330/330D Installation Manual 190-00207-02 Rev K (June 2005), Table 4-1 | Full for Rev K (newer revisions may use reserved pins) |
| Garmin | GTX 327 | `garmin/gtx-327.json` | GTX 327 Installation Manual 190-00187-02 Rev K (Jan 2005), Table 4-1 | Full |
| Garmin | GNS 530W | `garmin/gns-530w.json` | 500W Series Installation Manual 190-00357-02 Rev E (March 2008), 4.1.1, 4.1.4, 4.1.5 | Partial: P5050 (TAWS/I/O) not included |
| Garmin | GNS 430W | `garmin/gns-430w.json` | 400W Series Installation Manual 190-00356-02 Rev E (March 2008), 4.1.1–4.1.3 | Partial: P4050 not included |
| Garmin | G5 (certified) | `garmin/g5.json` | G5 Part 23 AML STC Installation Manual 190-01112-10 Rev 29 (Dec 2021), Appendix A.1 | Full |
| Garmin | GMU 11 | `garmin/gmu-11.json` | Same manual, A.2 | Full |
| Garmin | GAD 29/29B/29D | `garmin/gad-29.json` | Same manual, A.3 | Full |
| Garmin | GAD 13 | `garmin/gad-13.json` | Same manual, A.4 | Full |
| Garmin | GMA 340 | `garmin/gma-340.json` | GMA 340 Installation Manual 190-00149-01 Rev L, Table 2-1 | Full |
| Garmin | Configuration module (011-00979-03 / -00) | `garmin/config-module.json` | GTN 6XX/7XX Part 23 AML STC Maintenance Manual 190-01007-A1 Rev 5, 6.6, Tables 6-2, 6-3 | Full (4 wires). Color-to-signal pairing read from the table's column order in a text copy: check against the drawing |
| Garmin | GMA 345 / 342 | `garmin/gma-345.json` | GMA 342/345 Installation Manual 190-01878-02 Rev 6 (July 2023), Tables 4-1, 4-2 | Full |
| PS Engineering | PMA8000BT | `ps-engineering/pma8000bt.json` | PMA8000BT Installation and Operator's Manual 200-890-1702, New (April 2011), Section 2.9 | Full |
| S-TEC | System 20/30 turn coordinator/roll computer (01260) | `s-tec/system-20-30-turn-coordinator.json` | S-TEC Flight Line Service Manual for Rate Based Autopilots 87102 (1st Ed. May 2001, 1st Rev. May 2003), dwg 10113 Rev G, 10114 Rev B | Partial: pins drawn on the interconnect only |
| S-TEC | System 30 / 30 ALT pitch computer (01261) | `s-tec/system-30-pitch-computer.json` | Same manual, dwg 10113 Rev G, 10115 Rev D | Partial: pins drawn only |
| S-TEC | System 40/50 programmer/computer (0129–0132) | `s-tec/system-40-50-programmer-computer.json` | Same manual, dwg 1013 Rev L (sheet 1), 1014 Rev P | Partial: pins drawn only |
| S-TEC | System 55 programmer/computer (01192) | `s-tec/system-55-programmer-computer.json` | Same manual, dwg 1093 Rev F | Partial: pins drawn only |
| S-TEC | System 55X programmer/computer (01192) | `s-tec/system-55x-programmer-computer.json` | Same manual, dwg 1093 Rev G | Partial: P1 and P2 are full DD-50s (REV-171), but only the drawn pins have functions |
| S-TEC | System 60/65 roll flight guidance computer (0109) | `s-tec/system-60-roll-computer.json` | Same manual, dwg 1001 Rev K, 1002 Rev N, 1016 Rev F, 1003 Rev W | Partial: pins drawn only |
| S-TEC | System 60-2/65/PSS pitch flight guidance computer (0110) | `s-tec/system-60-pitch-computer.json` | Same manual, dwg 1002 Rev N, 1016 Rev F, 9913-1 Rev G | Partial: pins drawn only |
| S-TEC | System 60-1 programmer | `s-tec/system-60-1-programmer.json` | Same manual, dwg 1001 Rev K | Partial: pins drawn only; part number not on the drawing |
| S-TEC | System 60-2 programmer/annunciator | `s-tec/system-60-2-programmer-annunciator.json` | Same manual, dwg 1002 Rev N (pitch pins traced; they match dwg 1016) | Partial: pins drawn only; part number not on the drawing |
| S-TEC | System 65 programmer | `s-tec/system-65-programmer.json` | Same manual, dwg 1016 Rev F | Partial: pins drawn only |
| S-TEC | System 65 remote annunciator (37 + 50 pin) | `s-tec/system-65-annunciator.json` | Same manual, dwg 1016 Rev F | Partial: pins drawn only |
| S-TEC | Pitch stab. pitch programmer/annunciator (0116/0117) | `s-tec/pitch-stab-programmer-annunciator.json` | Same manual, dwg 9913-1 Rev G | Partial: pins drawn only |
| S-TEC | ST-360 altitude/VS selector/alerter (01279) | `s-tec/st-360-altitude-selector-alerter.json` | Same manual, dwg 1093 Rev G (Optional Altitude/Vertical Speed Selector); P/N and compatibility from the ALT/VS Selector/Alerter 01279 POH, 3rd Ed. (Jun 24 2016), cover and 1.3 | Partial: pins drawn only (20); connector type and designation unknown (named P1 as a placeholder) |
| S-TEC | System 55/55X remote annunciator | `s-tec/system-55x-remote-annunciator.json` | Same manual, dwg 1093 Rev G (Annunciator) | Partial: pins drawn only (14); flight director pins left out; part number not on the drawing |
| S-TEC | Turn coordinator (rate gyro connector) | `s-tec/turn-coordinator.json` | Same manual, dwg 1013, 1093, 1001, 1002, 1016 | Full for the autopilot connector (A–E) |
| S-TEC | D.G. 6401 / 6406 | `s-tec/directional-gyro-6406.json` | Same manual, dwg 10113, 1013, 1093, 1001, 1002, 1016 | Partial: autopilot heading pins only |
| S-TEC | Altitude transducer (0111) | `s-tec/altitude-transducer.json` | Same manual, dwg 10113, 1013, 1093, 1002, 1016, 9913-1 | Full (3 pins) |
| S-TEC | Roll/trim servo | `s-tec/roll-trim-servo.json` | Same manual, all system drawings | Partial: pins drawn only (1–4, 9) |
| S-TEC | Pitch servo (0107/0108) | `s-tec/pitch-servo.json` | Same manual, all system drawings | Partial: pins drawn only; dwg 1013 shows a pin 5 with no wire identified |
| S-TEC | HSI 6443 indicator (CN-1) | `s-tec/hsi-6443.json` | Same manual, dwg 1094 Rev K, 10114 Rev B | Partial: autopilot synchro pins only |
| Trig Avionics | TT21 / TT22 | `trig/tt22.json` | TT21/TT22 Installation Manual 00560-00 Issue AI (5 March 2010), 5.5.1 | Full for Issue AI (later issues may use reserved pins) |
| Trig Avionics | TC20 controller | `trig/tc20.json` | Same manual, 5.7.1 | Full |
| (example) | Sample LRU | `examples/sample-lru.json` | Made up, for trying the app | n/a |

Several sources are not the latest revision (GNS 430W/530W Rev E, GTX 330 Rev K, TT22 Issue AI, PMA8000BT "New"). Comparing against the current revision is worthwhile before relying on RESERVED/SPARE pins.

## Needs review against the manual

The groups (LRU-32) were made by script. The Garmin templates have since been checked against their manuals (see `plans/research/template-review-garmin.md`); every other template still needs that check. These are the groups and links most likely to be wrong:

- **All templates but Garmin's:** groups against the interconnect drawings; the rule-made pairs, triples and TX/RX links against the wiring diagrams (which pins the manual actually twists or shields, and whether a shield terminates at the unit or the far end: no template records shields yet).
- **Bendix/King KX 155A / KX 165A:** no I/O column, so few signal types. "AUDIO ALERT" sits in NAV audio. P155A2's "INTERCOM MIC KEY" sits in Audio; COM's mic key on P155A2-C duplicates P155A1-6. The Glideslope and Nav indicator pins appear twice (two rows of the edge connector), so no indicator pairs were made: check which pins pair. The COM audio pair (9 with K) was paired by hand from its name. OBI and DME are separate groups: check they match the manual's interconnect.
- **Garmin (reviewed 2026-12-05), still open:**
  - GMA 345: J3402-21 GROUND is in no functional table, so it stays with Power; the shared returns (J3401-43 for ALERT 3, ALERT 4 and AUX 3; J3402-14 for ALERT 2 and FAILSAFE) have no links.
  - GNS 430W / 530W: VLOC REMOTE TRANSFER stays with the VOR/LOC pins; the P4050/P5050 TAWS/I/O connector is still missing.
  - GTX 327: the manual contradicts itself on RS-232 IN 2 (pin 2 or 19), pin 16's name and pin 24's direction (left blank); the Table 3-1 contact conflict is unchanged.
  - Config module: the GTX 3X5 and GTN manuals disagree on the crimp contact (socket 336-00021-01 or pin 336-00021-00).
  - Newer revisions exist for the GNS 400W/500W (Rev G, M) and GTX 330 (Rev R) but weren't used.
- **Dynon SV-EMS-220:** thermocouple pairs were ordered by the ANSI color code (red is negative); RPM and fuel flow inputs have no signal type. The 6-cylinder thermocouple harness P/N is missing.
- **Dynon SV-AP-PANEL:** the trim motor pins (7, 8) aren't paired (motor drive, not a signal pair): check the manual.
- **Dynon SV-ADAHRS-200 / SV-NET-SERVO:** SKYVIEW EMS AUXILIARY VOLTAGE has no signal type; the network pins have no sub-groups.
- **Trig TT22 / TC20:** CONTROLLER POWER is in Controller bus with signal type discrete-out (it's a power output). TIS TRAFFIC OUT and GPS POSITION IN are separate ports, not a TX/RX pair.
- **ACK A-30:** two RS232 OUT pins (7, 14) and STROBE (6) have no partner or type; check the Mod 8 wiring.
- **Garmin config module:** no connector (four flying leads); the pin-to-color pairing was read from a text copy (see its notes).

## Documents needed

None of these could be added because no readable pinout was found. Each needs its installation manual (or the pinout pages from it). Scanned manuals are fine, as long as the pin tables are legible.

### S-TEC (Genesys Aerosystems)

The S-TEC templates above come from the interconnect drawings in the Flight Line Service Manual (87102). Those drawings show only the pins the installation wires, so every S-TEC computer and programmer template is partial. Still needed:

- **ST-360 installation data** (Installation Bulletin 360 or the 01279 installation manual): its connector type, contact count, directions and selector-side wire colors aren't on dwg 1093.
- **System 55X flight director:** not wanted for now; the remote annunciator's flight director pins (9 to 12, 16 to 19, 21, 23) are left out of its template.
- **Installation manuals with full connector pin lists** for all systems (System 55/55X: Genesys/S-TEC document 87109 or the aircraft-specific STC installation data), to fill in the pins the interconnect drawings leave out and to confirm part numbers for the System 60/65 programmers.
- **System 30 ALT altitude hold switch (03905)**: dwg 10115 draws its 12 rear pins, but the wiring to the pitch computer can't be traced reliably in the scan.
- **System 55X remote annunciator**: dwg 1093 Rev G shows its pins (computer link, flight director and dual annunciator outputs), but not what unit it is or its part number.
- **System 550**, **System 60 PSS** (the pitch stab. drawing covers the pitch side only) and the **dual annunciator**: no drawing in the manual.
- **ST-180 / ST-360 / ST-361** (if used): installation manual.

### Bendix/King (Honeywell)

- **KI 208 / KI 209 / KI 209A** VOR/LOC(/GS) indicators: Installation Manual 006-00140-0004 Rev 4 (Aug 2002) or later. Copies seen online show the pinout lists (Figures 2-1, 2-2) only as images that could not be read.
- **KI 202, KI 203, KI 204, KI 206** indicators: installation manuals.
- **KX 155 / KX 165 (original, non-A)**, with and without glideslope: installation manual. The pinout differs from the KX 155A (see the 155A manual's retrofit caution), so the 155A template must not be used for them.
- **KX 155A without glideslope (-0201) cross-check**: the 155A template covers both part numbers; GS pins are simply unused on -0201.
- **KMA 24 / KMA 24H / KMA 28**: installation manual (KMA 24H-70/71: 006-0586-00).
- **KT 76A / KT 78A / KT 76C**: installation manual (a published pinout link at aeroelectric.com is gone).
- **KR 87** ADF (and KA 44B antenna, KI 227/228 indicators): installation manual.
- **KN 62 / KN 64** DME: installation manual.

### Garmin

- **GTN 650Xi / 750Xi** (and GTN 650/750): TSO installation manual 190-01004-02 or Part 23 AML STC Installation Manual 190-01007-C0 (not publicly downloadable from Garmin's static site).
- **GI 106A** CDI: installation manual (the PDF found was only a one-page spec sheet).
- **GTR 225 / GNC 255**: TSO installation manual 190-01182-02 (only the software supplement 190-01182-10 was downloadable).
- **GFC 500** autopilot (GMC 507 mode controller, GSA 28 servos): Part 23 AML STC installation manual 190-02291-00 or equivalent.
- **GTX 330 current revision** (Rev R or later, ES models) to confirm the reserved pins.

### Others

- **Artex ELT 345**: installation manual A3-06-2880 (download from the seaerospace link failed).
- **uAvionix tailBeaconX / skyBeacon**: STC installation manual UAV-1003599-001 (uavionix.com returns 403 to automated download).
- **Avidyne IFD540 / IFD440**: installation manual.
- **Aspen Evolution E5 / PFD 1000**: installation manual.
- **Narco** (MK 12D, AT150, AT165): installation manuals.
- **ACK E-01 ELT**: installation manual.
- **PS Engineering PMA8000G and other PMA8000 models** (B, C, D, E): each has its own manual; pinouts differ slightly from the BT.
- **Trig TY91/TY92** COM radio and a current TT22 manual issue (2017 Issue AP or later).

## Ideas for later

- Dynon certified: SV-COM-PANEL and SV-COM-T25/T8 (Tables 80, 81 in the same HDX manual) and SV-INTERCOM-2S; a generic "SkyView Network D9" connector template.
- Garmin G5 for experimental aircraft (190-02072-01) and GI 275 (190-02246-11), both on Garmin's static site.
- Garmin GDL 88 / GDL 82, GTX 335/345 "R" remote variants with the GTX 3X5 diversity connector, GA 35 / GA 56 antennas (coax only).
- Garmin GPS 155XL / GNC 300XL (190-00067-22 Rev E was found on EAA chapter 245's site).
- Bendix/King KAP 140 / KFC 225 autopilots, KLN 94 GPS.
- Collins/Rockwell, Becker and Funke equipment for European aircraft.
- Shared building blocks: DB-9/DB-15/DB-25 altitude-encoder harnesses, generic CDI (left/right/to/from/flag/resolver), headset/mic jacks.
- Where a manual gives wire colors (A-30, SV-ADAHRS-200, SV-NET-SERVO), they're on the pins as `color`. Other Dynon modules on the same SkyView Network D9 harness could get the same colors once checked against their tables.
