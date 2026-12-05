# Connector data for the LRU templates

Research for LRU-10, LRU-12 and LRU-14 in `plans/design/lru.md`: for every connector of every template in `resources/templates/`, the connector type, gender on the unit, contact count, face layout and the harness side (mating plug, crimp contacts, backshell).

Date: 2026-12-05.

Every value below was read from the template's own source manual (the document and revision in `plans/templates.md`), except where a row says otherwise. Nothing is guessed. Where a value had to be worked out from facts in the source rather than read directly, the row says so and gives the reasoning ("derived"). For example, if the harness connector takes pin contacts, the unit's connector must take sockets. "Not found" means the source doesn't give the value, and the gaps list at the end names the missing document.

Conventions:

- **Gender (unit side)** is the contact type on the unit's own connector: *pins* (male) or *sockets* (female). Garmin, Trig and Dynon name the connector for the contacts it carries: D9M has pins, D25F has sockets.
- **Contacts** is the connector's full contact count (positions), not the number of pins the template uses.
- **Confidence:** *High* means the value was read directly from a table or text that ties it to this connector. *Medium* means it was read from an exploded drawing's leader lines, taken from a shared kit, or derived as explained. *Low* means it is only implied.
- In the source column, "IM" means installation manual.

---

## 1. ACK Technologies

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `ack/a-30.json` | J1 (DB-15) | D-sub 15, standard density (DA-15). Figure 3 labels it "DP-15" | Pins (derived: Figure 3 labels the supplied cable's connector "DP-15 FEMALE CONNECTOR") | 15 | Cable assembly **A30.11.01**, supplied with the unit and pre-wired. Add-on wire kit **A30.11.02** (Mod 8 and up) adds the wires for pins 1, 7 and 14 | Not found (factory cable) | Not found | A-30 Operation and Installation Manual, A30M Rev 06, Section 3 Pin Out, Figure 3 | Medium (gender derived) |
| `ack/e-04.json` | GPS DIN | Mini-DIN, 4 pin | Pins (derived: the harness side is a female jack) | 4 | **E-04.10.6**: "4 pin mini DIN jack (female), gold plated contacts, solder contacts" | Solder cups, no crimp contacts | Not separate: the jack's own outer housing, sealed with RTV (Fig. 12) | E-04 Installation/Operation Manual, E04M Rev 1.6, Section 6, Figures 11 to 13 | High (type, plug), Medium (gender) |

## 2. Bendix/King

The KX 155A and KX 165A connect through Molex printed-circuit-board edge connectors. The harness connector mates directly with the unit's circuit board, so the unit side is a card edge. Both units use the same installation kit, 050-03378-0000 (with glideslope) or -0001 (without).

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `bendix-king/kx-155a.json` | P155A1 | Molex PCB edge connector, 2 rows of 25 (1–25 and A–Z without G, I, O, Q), polarizing key between contacts 3 and 4 | Card edge (PCB fingers in the unit) | 50 | **030-01094-0088** "CONN HOUSING (2 X 2.50) W POLARIZING KEY" (derived: the 50-contact housing is 2 × 2.50 in long; the other kit housing has 18 positions) | **030-01107-0078** "CONNECTOR TERM 78T" (kit -0000) or **030-01107-0068** "68T" (kit -0001); "the last two digits … indicate the number of terminals" | Strain relief **047-05959-0002** (W/H) and **047-05960-0001** (W/F), 2 of each per kit. The manual doesn't say which goes on which connector | KX 155A/165A IM 006-10542-0003 Rev 3, Table 1-4, 1.4.2, 2.3.4, Figure 2-7 | Medium (housing-to-connector mapping derived; strain-relief mapping not given) |
| `bendix-king/kx-155a.json` | P155A2 | Molex PCB edge connector, 2 rows of 18 (1–18 and A–V without G, I, O, Q), keys between A–B and T–V | Card edge | 36 | **030-01094-0060** "CONN 18 POS" (derived: 2 × 18 = 36) | Same as P155A1 (030-01107-00xx) | As P155A1 | Same, Figure 2-8 | Medium |
| `bendix-king/kx-165a.json` | P165A1 | As P155A1 (same pin list, Figure 2-7) | Card edge | 50 | 030-01094-0088 (as above) | 030-01107-0078 / -0068 | 047-05959-0002, 047-05960-0001 | Same, Figure 2-7 | Medium |
| `bendix-king/kx-165a.json` | P165A2 | As P155A2 | Card edge | 36 | 030-01094-0060 | 030-01107-0078 / -0068 | As above | Same, Figure 2-9 | Medium |

Crimp tool: Molex hand crimper HT 1921. Extraction tool: Molex HT-1884 (P/N 005-02012-0011), from 2.3.4.

## 3. Dynon (SkyView HDX System IM 103261-000 Rev P)

Dynon sells pre-made harnesses rather than loose connector kits. The manual gives no part numbers for the loose connector shells or backshells. For installer-built D-sub harnesses, it recommends MIL crimp contacts (Table 64, section 31.3): socket **M39029/63-368** and pin **M39029/64-369**, for 20, 22 or 24 AWG. The contact column below uses the one that fits the harness side.

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `dynon/skyview-hdx-display.json` | D37 | D-sub 37, standard density (DC-37) | Pins (D37M) | 37 | Harness **SV-HARNESS-D37** (D37F, pre-wired, normally bundled with the display) | M39029/63-368 (socket), if building a harness | Not found | 31.5; 31.6.2 Table 72, Figure 150; 31.3 Table 64 | High |
| `dynon/sv-adahrs-200.json` | NETWORK D9 | D-sub 9, standard density (DE-9) | Pins (D9M) | 9 | SkyView Network cables **SV-NET-xxCC / xxCP** (D9F; lengths in section 3 list) | M39029/63-368 | Not found | 31.5 (Figure 147); 31.6.4 Table 73, Figure 152 | High |
| `dynon/sv-adsb-472.json` | D9 | D-sub 9 (DE-9). Not a SkyView Network connector | Sockets (D9F) | 9 | **SV-HARNESS-ADSB** (D9M on the harness) | M39029/64-369 (pin) | Not found | 16.2.1 heading "D9F on module / D9M on harness"; 31.6.7 Table 77, Figure 156 | High |
| `dynon/sv-ap-panel.json` | D15 | D-sub 15, standard density (DA-15) | Pins (D15M) | 15 | Installer-built D15F harness. Dynon offers none | M39029/63-368 | Not found | 31.6.9 Table 79, Figure 158; SV-AP-PANEL chapter ("create a D15F wire harness") | High |
| `dynon/sv-arinc-429.json` | D25 | D-sub 25, standard density (DB-25) | Sockets (D25F) | 25 | Installer-built D25M harness | M39029/64-369 | Not found | 15.2.1, Figure 104; 31.6.6 Table 76, Figure 155 | High |
| `dynon/sv-ems-220.json` | D37 | D-sub 37 (DC-37) | Pins (D37M) | 37 | **503424-000** EMS D37F Main Sensor Harness | M39029/63-368 | Not found | Table 17 (EMS chapter, p. 124); 31.5; 31.6.5 Table 74, Figure 153 | High |
| `dynon/sv-ems-220.json` | D25 TC | D-sub 25 (DB-25) | Sockets (D25F) | 25 | **503528-000** EMS D25M EGT/CHT 4-cylinder thermocouple harness. Table 75 is for the 6-cylinder harness, whose P/N wasn't captured | M39029/64-369 | Not found | Table 17; 31.6.5 Table 75, Figure 154 | High (4-cyl P/N), Medium (6-cyl) |
| `dynon/sv-net-servo.json` | D9 | D-sub 9 (DE-9) on the servo's flying leads | Pins (derived: the servo's seven wires are unterminated; the installer fits the D9M supplied with the SV-NET-SERVO harness) | 9 | **SV-NET-SERVO** harness (D9F side) | M39029/64-369 for the servo-side D9M | Not found | 31.5; 31.6.1 Table 71, Figure 149 | High (type), Medium (flying-lead arrangement) |
| `dynon/sv-xpndr-261.json` | D25 | D-sub 25 (DB-25) | Sockets (D25F) | 25 | **SV-HARNESS-XPNDR** (D25M, pre-wired, 15 ft, optional) | M39029/64-369 | Not found | 14.2.1, Figures 92/93; 31.6.8 Table 78, Figure 157 | High |

## 4. Garmin

Garmin numbers the unit's connector Jxxxx and the harness connector Pxxxx. All the D-sub contacts below are MIL crimp. Garmin's own part numbers:

- **336-00021-00**: high-density #22D pin, M39029/58-360, 22–28 AWG.
- **336-00044-00**: high-density pin for 18–20 AWG power.
- **336-00022-00 / 336-00022-02**: standard-density size 20 socket, M39029/63-368.
- **336-00023-00**: standard-density socket for 18 AWG power.
- **336-00024-00**: standard-density size 20 pin, M39029/64-369.

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `garmin/g5.json` | J51 | D-sub 9, standard density (DE-9) | Pins (derived: harness 1P51 takes sockets) | 9 | **330-00625-09** "Conn, Rcpt, D-Sub, Crimp Socket, 9 Ckt" in connector kit **011-03002-20** (with LPM), part of install kit 011-03892-01 | **336-00022-02** (or M39029/63-368). Table 3-4 prints "330-00022-02", which looks like a typo: Table 4-4 gives 336-00022-02 | **011-01855-20** backshell sub-assembly with hardware, jackscrew, 9 pin (Table 3-4). Table 4-4 lists the parts: backshell **125-00171-00**, clamp 115-01078-00, cover 115-01079-00 | G5 Part 23 AML STC IM 190-01112-10 Rev 29, Tables 3-1, 3-4, 4-4; Appendix A.1.1 | High |
| `garmin/gmu-11.json` | J111 | D-sub 9 (DE-9) | Pins (derived) | 9 | 330-00625-09 in kit **011-03002-00** (part of GMU 11 install kit 011-04349-90) | 336-00022-02 / M39029/63-368 | **011-01855-00** (125-00171-00 inside) | Same, Tables 3-2, 3-3, 4-4 | High |
| `garmin/gad-13.json` | J131 | D-sub 9 (DE-9) | Pins (derived) | 9 | 330-00625-09 in kit **011-03002-10** (ordered separately) | 336-00022-02 / M39029/63-368 | **011-01855-00** (125-00171-00 inside) | Same, Tables 3-3, 4-4; A.4.1 | High |
| `garmin/gad-29.json` | J291 | D-sub 9 (DE-9) | Pins (derived; Figure 6-9 draws it with pins 1–5 left to right on top) | 9 | **330-00625-09** in kit **011-03271-00** | **336-00022-02** (M39029/63-368), 11 per kit | **011-01855-00** (125-00171-00, clamp 115-01078-00, cover 115-01079-00) | Same, Tables 3-5, 4-5; A.3.1 | High |
| `garmin/gad-29.json` | J292 | D-sub 25, standard density (DB-25) | Sockets (derived: harness P292 takes pins; Figure 6-10 draws 13…1 on top) | 25 | **330-00624-25** "Conn, Plug, D-Sub, Crimp Pin, 25 Place". Table 4-6 calls it "MIL Crimp Socket", which looks like a copy error | **336-00024-00** (or M39029/64-369), 27 per kit | **011-01855-02** (backshell **125-00173-00**, clamp 115-01078-02, cover 115-01079-02) | Same, Tables 3-5, 4-6; A.3.2 | High (Table 4-6 wording conflicts) |
| `garmin/gma-340.json` | J1 | D-sub 44, high density (DB-44HD) | Sockets (derived: the kit supplies pin contacts) | 44 | **330-00185-44** "CONN, HI-DENS D-SUB, MIL-CRP" (2 per kit) | **336-00021-00** "CONT, PIN, MIL CRIMP, SIZE 22D", 100 per kit | **330-00220-25** "BACKSHELL, D-SUB, METAL" (2), nutplate 125-00046-00 | GMA 340 IM 190-00149-01 Rev L, Figure B2 (kit **011-00403-00** connector/rack kit; 1.4 lists connector kit **011-00652-00**), 2.5.1 Figure 2-1 | High |
| `garmin/gma-340.json` | J2 | As J1 | Sockets | 44 | 330-00185-44 | 336-00021-00 | 330-00220-25 | Same | High |
| `garmin/gma-345.json` | J3401 | D-sub 44, high density (DB-44HD) | Sockets (derived) | 44 | **330-00185-44** "Hi Density D-Sub Connector, Mil Crimp, 44 ckt" in conn kit **011-02302-00** | **336-00021-00** (M39029/58-360), 22–28 AWG, 94 per kit; **336-00044-00** for 18–20 AWG power/ground (not in kit) | **011-00950-02** "Backshell w/Hardware 44 pin" (plus ground adapter 011-01169-00) | GMA 342/345 IM 190-01878-02 Rev 6, Tables 2-5, 3-1; 4.2 Figure 4-2 | High |
| `garmin/gma-345.json` | J3402 | As J3401 | Sockets | 44 | 330-00185-44 | 336-00021-00 / 336-00044-00 | 011-00950-02 | Same | High |
| `garmin/gns-430w.json` | P4001 (main) | D-sub 78, high density (DD-78HD) | Sockets (derived) | 78 | **330-00185-78** (kit **011-00351-00**) | **336-00021-00** (M39029/58-360) | **330-00220-50**, nutplate 125-00045-00 | 400W Series IM 190-00356-02 Rev E, Table 3-4, Figure F-2, 4.1.1 | Medium (backshell from drawing leader lines) |
| `garmin/gns-430w.json` | P4002 (COM) | D-sub 25, standard density (DB-25) | Pins (derived: harness takes sockets; 4.1.2 shows 1 at top left looking at the rear of the unit) | 25 | **330-00184-25** | **336-00022-00** (M39029/63-368, 20–24 AWG); **336-00023-00** for 18 AWG power/ground pins 11, 12, 21, 22 (sleeve with tubing 312-00005-05) | **330-00220-25**, nutplate 125-00046-00 | Same, Table 3-4, Figure F-2, 4.1.2 | Medium (backshell from drawing) |
| `garmin/gns-430w.json` | P4006 (NAV) | D-sub 44, high density (DB-44HD) | Sockets (derived) | 44 | **330-00185-44** | **336-00021-00** | **330-00220-25**, nutplate 125-00046-00 | Same, Figure F-2, 4.1.3 | Medium |
| `garmin/gns-530w.json` | P5001 (main) | DD-78HD | Sockets | 78 | **330-00185-78** (kit 011-00351-00) | 336-00021-00 | **330-00220-50**, nutplate 125-00045-00 | 500W Series IM 190-00357-02 Rev E, Table 3-4, Figure F-2, 4.1.1 | Medium |
| `garmin/gns-530w.json` | P5002 (COM) | DB-25, standard density | Pins | 25 | **330-00184-25** | 336-00022-00; 336-00023-00 for pins 11, 12, 21, 22 | **330-00220-25**, 125-00046-00 | Same, 4.1.4 | Medium |
| `garmin/gns-530w.json` | P5006 (NAV) | DB-44HD | Sockets | 44 | **330-00185-44** | 336-00021-00 | **330-00220-25**, 125-00046-00 | Same, 4.1.5 | Medium |
| `garmin/gtx-327.json` | P3271 | D-sub 25, standard density (DB-25). Figure 4-1 shows 2 rows of 13/12 | Pins (Figure B-2: harness connector takes sockets) | 25 | **330-00184-25** "CONN., D-SUB, MIL CRP, SCKT, 25" (kit **011-00651-01**) | **336-00022-00** "CONT SCKT, MIL CRP, SIZE 20" (25); **336-00023-00** "SIZE 20-18" (5) | **330-00220-25** "BACKSHELL, D-SUB, METAL, 25"; nutplate 125-00046-00 | GTX 327 IM 190-00187-02 Rev K, Figure B-2, Figure 4-1. **Conflict:** Table 3-1 lists high-density pin contacts (336-00021-00 etc.) for P3271, which contradicts Figure B-2 and Figure 4-1 | Medium (conflict in source) |
| `garmin/gtx-330.json` | P3301 | D-sub 62, high density (DC-62HD) | Sockets (derived) | 62 | **330-00185-62** (connector kit **011-00583-00**) | **336-00021-00** (22–28 AWG, M39029/58-360); **336-00044-00** (18–20 AWG power); **336-00044-01** (16 AWG power) | **330-00220-37**, nutplate 125-00056-00 | GTX 330 IM 190-00207-02 Rev K, 3.2 Table 3-1, Figure B-2, Figure 4-1 | High |
| `garmin/gtx-335.json` | P3251 | DC-62HD | Sockets (derived) | 62 | **330-00185-62** "Connector, D-sub, HD, 62-pin" (connector kit **011-02977-00** for GTX 325/335) | **336-00021-00** "Pin contacts, #22D" | **125-00084-00** (backshell kit **011-00950-03**: strain relief 115-00499-03, cover 115-00500-03; shield block 117-00147-01 in ground adapter kit 011-01169-01) | GTX 3X5 TSO IM 190-01499-02 Rev 25, Table 4-1 and notes, 5.2 | High |
| `garmin/gtx-345.json` | P3251 | DC-62HD | Sockets | 62 | 330-00185-62 (kit **011-02977-01** for GTX 345) | 336-00021-00 | 125-00084-00 (kit 011-00950-03) | Same | High |
| `garmin/gtx-345.json` | P3252 | D-sub 15, high density (DE-15HD) | Sockets | 15 | **330-00185-15** "Connector, D-sub, HD, 15-pin" | 336-00021-00 | **125-00081-00** (backshell kit **011-00950-00**: strain relief 115-00499-00, cover 115-00500-00; shield block 117-00147-00 in ground adapter kit 011-01169-00) | Same, Table 4-1, 5.3 | High |
| `garmin/config-module.json` | (none: four flying leads) | Flying leads: 4-conductor harness from a potted module. The contacts go into the host unit's harness D-sub | n/a | 4 | n/a (the wires are inserted into the host's harness connector, e.g. P3251 or P1001) | **336-00021-01** "Socket contact, crimp #22D" (as printed) | n/a | **Not the template's source:** GTX 3X5 IM 190-01499-02 Rev 25, Table 4-2 (kit 011-00979-03: module 011-02178-00, harness 325-00122-00). The template's own source, GTN maintenance manual 190-01007-A1 Rev 5, wasn't available | Medium |

## 5. PS Engineering

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `ps-engineering/pma8000bt.json` | J1 | Sub-D 44 ("sub-miniature crimp-type"). The manual doesn't say high density, but a 44-contact D-sub only exists as DB-44HD, and the listed tooling uses the HD positioners (AMP 601966-6, Daniels K42) | Sockets (Appendix C: "Sub-D 44-pin, male on tray") | 44 | **120-891-2045-** "44-pin connector kit" (P/N printed truncated) | Not found (only crimp tools, Table 2-1) | **625-025-2465** "Backshell, connector"; retainer **431-881-0100** | PMA8000BT IM 200-890-1702 (New, April 2011), 1.6 kit 250-890-0000, 2.3.4, Table 2-1, Appendix C | Medium |
| `ps-engineering/pma8000bt.json` | J2 | As J1 | Sockets (Appendix D: "Sub-D 44-pin male on tray") | 44 | 120-891-2045- | Not found | 625-025-2465, retainer 431-881-0100 | Same, Appendix D | Medium |

## 6. S-TEC (Flight Line Service Manual for Rate Based Autopilots, P/N 87102, 1st Ed. May 2001, 1st Rev. May 2003)

This is a service manual, not an installation manual. It has no connector kit tables. The only connector facts are in Fig. 1-2 (Breakout Connections), which gives the pin count and gender of the programmer/computer connectors, and one note in section 4 about the 6443 HSI. In Fig. 1-2, each unit's connector is labelled "MALE", and the breakout box presents a "FEMALE" connector to the unit and a "MALE" one to the aircraft harness. So the unit side has pins and the aircraft harness side has sockets. Fig. 1-2 never says whether these are D-sub connectors.

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `s-tec/system-20-30-turn-coordinator.json` | P1 (39188) | 44-pin connector, family not stated | Pins ("44 PIN MALE" at 01260) | 44 | Aircraft cable assembly **39188-( )**. Connector P/N not found | Not found | Not found | 87102, Fig. 1-2 (SYS 20/30/30 ALT); dwg 10113 | Medium |
| `s-tec/system-30-pitch-computer.json` | P1 | 44-pin, family not stated | Pins (Fig. 1-2 groups 01261 with 01260 at "44 PIN MALE") | 44 | Cable assembly **39189-( )** (System 30) or **39195-( )** (30 ALT) | Not found | Not found | 87102, Fig. 1-2; dwg 10113, 10115 | Medium |
| `s-tec/system-40-50-programmer-computer.json` | P1 (50-pin) | 50-pin, family not stated | Pins ("50 PIN MALE") | 50 | Not found | Not found | Not found | 87102, Fig. 1-2 (SYS 40/50) | Medium |
| `s-tec/system-55-programmer-computer.json` | P1 (39123) | 50-pin, family not stated | Pins | 50 | Cable **39123** (connector P/N not found) | Not found | Not found | 87102, Fig. 1-2 (SYS 55/55X/550); dwg 1093 Rev F | Medium |
| `s-tec/system-55-programmer-computer.json` | P2 (39122) | 50-pin | Pins | 50 | Cable **39122** | Not found | Not found | Same | Medium |
| `s-tec/system-55x-programmer-computer.json` | P1 (39123) | 50-pin | Pins | 50 | Cable **39123** | Not found | Not found | Same; dwg 1093 Rev G | Medium |
| `s-tec/system-55x-programmer-computer.json` | P2 (39122) | 50-pin | Pins | 50 | Cable **39122** | Not found | Not found | Same | Medium |
| `s-tec/system-60-roll-computer.json` | RFGC | 50-pin | Pins ("0109 RFGC", "50 PIN MALE") | 50 | Not found | Not found | Not found | 87102, Fig. 1-2 (SYS 60-1/60-2/65/PSS) | Medium |
| `s-tec/system-60-pitch-computer.json` | PFGC (78-pin) | 78-pin | Pins ("0110 PFGC", "78 PIN MALE") | 78 | Not found | Not found | Not found | Same | Medium |
| `s-tec/hsi-6443.json` | CN-1 | DB-25 (section 4: "For the 6443 HSI, only the topmost DB-25 connector needs to be disconnected"; the template's CN-1 pins run to 25) | Not found | 25 | Not found (test extender cable 39308 is a tool, not the harness) | Not found | Not found | 87102, section 4 heading-system test | Low (that CN-1 is the "topmost DB-25" is inferred) |
| `s-tec/system-60-1-programmer.json` | P1 | Not found (pins drawn up to 50) | Not found | Not found | Not found | Not found | Not found | Fig. 1-2 lists the programmers (0101/0102 … 0141/0142) with no connector data | Not found |
| `s-tec/system-60-2-programmer-annunciator.json` | P1 (50-pin) | 50-pin (from the drawing); family not found | Not found | 50 | Not found | Not found | Not found | dwg 1002 Rev N | Not found (count only) |
| `s-tec/system-65-programmer.json` | P1 (37-pin) | 37-pin (from the drawing) | Not found | 37 | Not found | Not found | Not found | dwg 1016 Rev F | Not found (count only) |
| `s-tec/system-65-annunciator.json` | P1 (37-pin) | 37-pin | Not found | 37 | Not found | Not found | Not found | dwg 1016 Rev F | Not found (count only) |
| `s-tec/system-65-annunciator.json` | P2 (50-pin) | 50-pin | Not found | 50 | Not found | Not found | Not found | dwg 1016 Rev F | Not found (count only) |
| `s-tec/pitch-stab-programmer-annunciator.json` | P1 | Not found (pins drawn up to 37) | Not found | Not found | Not found | Not found | Not found | dwg 9913-1 Rev G | Not found |
| `s-tec/turn-coordinator.json` | P1 | Lettered contacts A–E; family not found | Not found | Not found | Not found | Not found | Not found | dwgs 1013, 1093, 1001, 1002, 1016 | Not found |
| `s-tec/directional-gyro-6406.json` | P1 | Lettered contacts A–E; family not found | Not found | Not found | Not found | Not found | Not found | Same | Not found |
| `s-tec/altitude-transducer.json` | P1 | Not found (3 pins drawn) | Not found | Not found | Not found | Not found | Not found | Same | Not found |
| `s-tec/pitch-servo.json` | P1 | Not found (pins up to 9 drawn) | Not found | Not found | Not found | Not found | Not found | Same | Not found |
| `s-tec/roll-trim-servo.json` | P1 | Not found (pins 1–4, 9 drawn) | Not found | Not found | Not found | Not found | Not found | Same | Not found |

## 7. Trig Avionics (TT21/TT22 IM 00560-00 Issue AI, 5 March 2010)

Installation kit **00668-00**, section 4.4. The manual says the D connectors are MIL-C-24308 parts with crimp contacts (5.9).

| Template file | Connector | Type | Gender (unit side) | Contacts | Mating plug P/N | Crimp contact P/N | Backshell P/N | Source | Confidence |
|---|---|---|---|---|---|---|---|---|---|
| `trig/tt22.json` | 25-WAY D | D-sub 25, standard density (DB-25), MIL-C-24308 | Sockets ("single 25 way female socket") | 25 | **00728-00** "25 way D-type contact housing (male)" | **00729-00** "Crimp Terminal, Male, 22-24 AWG" (20 per kit); MIL **M39029/64-369** (20–24 AWG) | **00726-00** "Headshell, 25 way" | 4.4 kit table; 5.5; 5.9 | High |
| `trig/tc20.json` | 9-WAY D | D-sub 9 (DE-9), MIL-C-24308 | Pins ("single 9 way D type male connector") | 9 | **00727-00** "9 way D-type contact housing (female)" | **00730-00** "Crimp Terminal, Female, 22-24 AWG" (9 per kit); MIL **M39029/63-368** | **00725-00** "Headshell, 9 Way" | 4.4; 5.7; 5.9 | High |

---

## 8. Face layouts by connector type

All views below are **looking at the mating face of the unit's connector** unless marked otherwise. That is the same as "looking at the rear of the unit", which Garmin uses. Row 1 is the long (wide) row of the D shell, drawn on top.

### Shell sizes and rows (D-sub family)

From MIL-DTL-24308 / IEC 60807-3 via the Wikipedia "D-subminiature" article (contacts per row, wide row first):

| Density | Type | Contacts | Rows (contacts per row) | Pitch |
|---|---|---|---|---|
| Standard | DE-9 | 9 | 5, 4 | 0.1087 in along the row, rows 0.112 in apart, rows offset by half a pitch |
| Standard | DA-15 | 15 | 8, 7 | as above |
| Standard | DB-25 | 25 | 13, 12 | as above |
| Standard | DC-37 | 37 | 19, 18 | as above |
| Standard | DD-50 | 50 | 17, 16, 17 | as above |
| High | DE-15HD | 15 | 5, 5, 5 | 0.090 in along the row, 0.078 in between rows |
| High | DA-26HD | 26 | 9, 9, 8 | as above |
| High | DB-44HD | 44 | 15, 15, 14 | as above (same shell as DB-25) |
| High | DC-62HD | 62 | 21, 21, 20 | as above (same shell as DC-37) |
| High | DD-78HD | 78 | 20, 19, 20, 19 | as above (same shell as DD-50) |

The Wikipedia page doesn't give the numbering. The numbering rules below are read from the manuals' own face drawings.

### Numbering, standard density (2 rows)

- **Pins (male), mating face:** contact 1 at the left end of the wide row, numbering left to right along it, then the narrow row left to right. DB-25 male: 1–13 top, 14–25 below.
  - Garmin 400W IM 190-00356-02 Rev E 4.1.2 (J4002, pins, "view looking at rear of unit"): `1 … 13 / 14 … 25`.
  - Trig TT21/TT22 IM Issue AI 5.5, harness male D25 "viewed from the wiring side": 13 at left, 1 at right. That is the mirror image, so the two agree.
- **Sockets (female), mating face:** the mirror image: contact 1 at the right end of the wide row, numbering right to left. DB-25 female: `13 … 1 / 25 … 14`.
  - Garmin G5 IM 190-01112-10 Rev 29, Figure 6-10 (GAD 29 J292).
  - Dynon HDX IM Rev P, Figures 155 and 157: the harness D25M seen from its rear, which is the same picture.
- **DE-9:**
  - Male face `1 2 3 4 5 / 6 7 8 9`: G5 IM Figures 6-7, 6-9, 6-11 (J51, J291, J131).
  - Female face `5 4 3 2 1 / 9 8 7 6`: the TC20 female harness from its wiring side (Trig 5.7) is the mirror; Dynon Figures 152 and 156 show the D9M seen from its rear, the same picture as the female face.
- **DC-37:**
  - Male face `1 … 19 / 20 … 37`: Dynon Figure 150 (the D37F harness from its rear, the same picture as the male face).
- **DA-15:**
  - ACK A-30 IM Figure 3 draws the female cable connector on its side, with pins 1–8 in one column and 9–15 in the other. It gives no view direction. Dynon Figure 158 also covers the D15, but its numbering wasn't transcribed.
  - The 1 … 8 / 9 … 15 pattern follows the same rule as the other shells, but no source drawing of the mating face was read.
- **DD-50 (S-TEC):** no numbering drawing in the source. Rows per the table above.

### Numbering, high density

- **DE-15HD, sockets** (GTX 3X5 IM 190-01499-02 Rev 25, 5.3 J3252, "view is looking at the back of the unit"): `5 4 3 2 1 / 10 9 8 7 6 / 15 14 13 12 11`.
- **DB-44HD, sockets:** `15 … 1 / 30 … 16 / 44 … 31`.
  - GMA 340 IM Rev L Figure 2-1, viewed from the back of the rack.
  - GMA 342/345 IM Rev 6 Figure 4-2, viewed from the back of the unit.
  - 400W/500W IM 4.1.3 / 4.1.5 (P4006/P5006), view looking at the rear of the unit.
- **DC-62HD, sockets:** `21 … 1 / 42 … 22 / 62 … 43`.
  - GTX 330 IM Rev K Figure 4-1.
  - GTX 3X5 IM Rev 25 5.2 J3251, "view is looking at the back of the unit".
- **DD-78HD, sockets** (400W/500W IM Rev E 4.1.1, P4001/P5001, "view looking at rear of unit"):
  - The drawing shows the shell with its wide side **down**: `60 … 78` (top, 19), `40 … 59` (20), `21 … 39` (19), `1 … 20` (bottom, 20), all numbered left to right.
  - Turned 180° so the wide side is up, this is `20 … 1 / 39 … 21 / 59 … 40 / 78 … 60`, the same pattern as the other socket faces.
  - The layout engine should keep a **mounting orientation** (0° or 180°) separate from the connector type, since Garmin mounts this one inverted.
- **Pins (male), high density:** no manual in this set draws a male HD face, because every HD unit connector here takes sockets. By the mirror rule it would be 1 at the left of the wide row. Not verified from a source.

### Other connector types

- **Molex PCB edge connector (KX 155A/165A):**
  - Two rows: numbers 1–25 (P155A1) or 1–18 (P155A2) on one side, letters A–Z without G, I, O, Q on the other. After Z, the letters A, B, C repeat as underlined A, B, C (Figure 2-7).
  - Polarizing keys: between 3 and 4 (P155A1/P165A1); between A and B, and between T and V (P155A2/P165A2) (2.3.4, Figure 2-12).
  - The manual doesn't give the pitch or which side of the board carries numbers.
- **Mini-DIN 4 (ACK E-04)**, Figure 11, "looking at back side of jack (solder cups)" on the female harness jack: `3 4` (top), `2 1` (bottom), around the centre key. The mating face is the mirror image. No other source was checked.
- **Flying leads:** the Garmin configuration module (4 wires) and the SkyView servo (7 wires; section 31.5) have no connector on the unit itself.
- **Lettered A–E connectors (S-TEC turn coordinator, D.G.):** the connector family and face layout are not in the source.

---

## 9. Gaps, and the documents that would fill them

1. **S-TEC: every connector's type, mating plug, contacts and backshell.** The service manual 87102 has none of these. It needs the S-TEC installation manuals for each system and the STC installation data for the airframe: System 20/30, 40/50, 55/55X, 60-1, 60-2, 65 and PSS. For the 55X alone it also needs the cable assembly drawings for 39122, 39123, 39188, 39189 and 39195. Also missing:
   - the servo, altitude-transducer, turn-coordinator and D.G. connector types (lettered A–E connectors are probably circular, but nothing says so);
   - the programmer/annunciator connectors (0101/0102, 0103/0104, 0116/0117, 0141/0142);
   - the face numbering of the 44-, 50- and 78-pin computer connectors.
2. **S-TEC HSI 6443 CN-1:** the gender and which DB-25 it is. Needs the 6443 HSI installation manual.
3. **Dynon: backshell and loose connector P/Ns.** The HDX manual only sells pre-made harnesses and names the MIL contact types (Table 64). Possible sources: Dynon's harness drawings, or SV-HARNESS-D37 / SV-HARNESS-XPNDR / SV-HARNESS-ADSB product documentation. Also missing: the P/N of the 6-cylinder thermocouple harness. It may be further down Table 17 (EMS chapter, p. 124) but wasn't captured in this pass.
4. **PS Engineering PMA8000BT:** the full connector kit P/N (printed as "120-891-2045-"), the crimp contact P/N, and confirmation of high density. Needs a later revision of 200-890-1702 or PS Engineering's connector kit sheet.
5. **ACK A-30:** the connector P/N, contacts and hood of cable A30.11.01. The cable comes ready-made and the manual gives no piece parts. Needs an ACK parts list. A later E-04 manual (a 15-pin Sub-D remote, hood Assmann N30E900000) was seen but isn't the template's source.
6. **ACK E-04:** the unit-side mini-DIN gender is only derived. The RJ-11 remote cable and BNC coax aren't in the template.
7. **Bendix/King KX 155A/165A:**
   - which strain relief (W/H or W/F) goes on which connector;
   - confirmation that housing -0088 is the 50-contact and -0060 the 36-contact connector;
   - contact pitch and which board side is numbered.
   Needs the KX 155A/165A maintenance manual or Molex drawings for the housings.
8. **Garmin GTX 327:**
   - **Conflict:** Table 3-1 (high-density pin contacts) disagrees with Figure B-2 and Figure 4-1 (standard-density socket connector). Check a later revision of 190-00187-02.
   - The template's numbering source, GTX 330 current revision (Rev R or later), should also be checked for kit changes.
9. **Garmin G5 family:** two typos in Rev 29. Table 3-3/3-4 print contact "330-00022-02" (Table 4-4 says 336-00022-02), and Table 4-6 calls the 25-pin pin-contact plug "MIL Crimp Socket". Check Rev 30 or later.
10. **Garmin GNS 430W/530W:** the backshell-to-connector mapping is from Figure F-2 leader lines only, and the manual is the March 2008 Rev E. The P5050/P4050 connector (330-00185-78, backshell 330-00220-50, kit 011-00558-00) is known but isn't in the templates.
11. **Garmin configuration module:** the template's source, GTN maintenance manual 190-01007-A1 Rev 5, wasn't available. The values come from the GTX 3X5 manual (Table 4-2), which prints the contact as a *socket* 336-00021-01. That looks inconsistent with the pin contacts P3251 takes, so check it against 190-01007-A1.
12. **Male high-density face layout** and the **DA-15 / DD-50 mating-face numbering:** no manual in this set draws them. A connector maker's drawing would settle them, for example the ITT Cannon D*MA / D*M high-density catalog or a Positronic D-sub catalog page with contact arrangements, or MIL-DTL-24308 itself.
13. **Shield termination and keying (LRU-13, Later):** only Garmin (backshell shield blocks, ground adapter kits) and the KX 155A polarizing keys give anything. Not collected systematically.

## Sources

- Garmin, Bendix/King, Dynon, ACK, Trig and PS Engineering manuals: the copies used for the templates (revisions as listed in `plans/templates.md`). The G5 IM 190-01112-10 Rev 29 and GMA 342/345 IM 190-01878-02 Rev 6 were re-read from static.garmin.com/pumac/.
- S-TEC Flight Line Service Manual 87102 (1st Ed. 2001, 1st Rev. 2003): avionteq.com/Document/S-Tec-Service-Manual.pdf.
- D-sub shell sizes and pitch: en.wikipedia.org/wiki/D-subminiature (citing MIL-DTL-24308 / IEC 60807-3).
