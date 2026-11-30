# Blob v2: große Dateien, die streamen

## Kontext

martl will vor dem Hacker-News-Post ein Launch-Video in die Gruppe „YC-Combinator Show“ posten. Das scheitert heute an
zwei Stellen. Erstens ist ein Blob höchstens 2 MB groß. Zweitens wird er als Ganzes übertragen: als base64 in einer
JSON-Zeile, ohne Backpressure, auf derselben Leitung wie der Sync.

Die Grenze steckt an vielen Stellen:
- `MAX_BLOB` in `packages/core/src/blobs.ts:19`;
- `attachmentOf` verwirft sogar Karten über 2 MB (`blobs.ts:113`);
- `BlobStore`, der Speicherknoten, die Daemon-RPC (`MAX_BODY` 4 MB) und der WebSocket (1 MB pro Nachricht).

Die Oberfläche kann Video schon inline zeigen (`MediaAttachment`, `attachments.tsx:176`). Sie lädt dafür aber die ganze
Datei als base64 und macht daraus eine Object-URL. HTTP Range gibt es nirgends.

**Ziel:** Eine Datei bis 2 GB wird in einem Chat (zuerst) als Video angehängt. Sie wird in Stücken verschlüsselt und über
einen Merkle-Baum geprüft. Sie wird auf einer eigenen Spur übertragen, die den Sync nicht blockiert. Sie spielt mit
Spulen sowohl in der Desktop-App als auch in Weave Web, auch auf dem iPhone. Blob v1 bleibt unverändert für Bilder und
kleine Dateien.

## Entwurf

### 1. Format (`packages/core/src/files.ts`, neu)
- **Stücke:** Die Datei wird in Stücke zu 256 KiB Klartext geteilt.
  - Jedes Stück ist XChaCha20-Poly1305 mit einem eigenen Zufallsschlüssel pro Datei.
  - Die Nonce wird aus dem Index des Stücks abgeleitet. Das ist sicher, weil jeder Schlüssel nur einmal pro Index benutzt wird.
  - AAD ist `weave/file/v1 ‖ Index ‖ Anzahl der Stücke`. Damit kann niemand Stücke vertauschen oder die Datei kürzen.
- **Merkle-Baum über die Chiffretexte:**
  - Blatt = `sha256(0x00 ‖ Stück)`, Knoten = `sha256(0x01 ‖ L ‖ R)`, ein ungerades letztes Blatt wird nach oben gereicht.
  - Die **Wurzel ist die ID** der Datei.
  - Die Blattliste („outboard“, 32 B pro Stück, 64 KB bei 500 MB) wird von Peers zuerst geholt und gegen die Wurzel geprüft.
  - Danach wird jedes Stück einzeln gegen sein Blatt geprüft. Damit holt man beliebige Bereiche von beliebigen,
    auch nicht vertrauenswürdigen Peers.
- **Referenz:** `wfile:<wurzel>.<schlüssel>` (neuer Präfix, `parseFileRef`/`formatFileRef`).
  - Die Anhangskarte trägt weiter `{ref, name, size, type}`.
  - `attachmentOf` nimmt `wfile:` bis `MAX_FILE` = 2 GB, für `wblob:` bleibt es bei 2 MB.
- **Funktionen:** `encryptChunk`/`decryptChunk`, `merkleRoot(leaves)`, `checkOutboard(root, leaves)`,
  `chunkRange(from, to, size)` (Bytebereich → Stückindizes). Daneben die Tests.

### 2. Speichern und Hochladen im Knoten (`packages/node/src/filestore.ts`, neu)
- **Ablage:** Pro Wurzel ein Ordner mit `outboard` und je einer Datei pro Stück (`<i>`). Das funktioniert auch mit dem
  `node:fs`-Shim von Weave Web, der Dateien als SQLite-Zeilen auf OPFS hält (`apps/web/src/host/fs.ts`).
  Dazu kommen `have(root)` (Bitfeld) und `get(root, i)`.
- **Hochladen in Teilen**, damit nichts über `MAX_BODY` oder die IPC geht:
  - `fileBegin({type, size}) → id`, dann `fileAppend(id, base64)` mit höchstens 4 Stücken pro Aufruf, dann
    `fileEnd(id) → Attachment`.
  - Verschlüsselt und gehasht wird pro Stück, die Wurzel entsteht am Ende.
  - In `content.ts` neben `putFile` (`content.ts:512`), dazu `backend.ts`, `node.ts` und die Allow-Listen
    (`methods.ts` desktop/web).
- **Lesen mit Bereich:** `fileRange(ref, from, to) → bytes`.
  - Holt die fehlenden Stücke über den Fetcher, prüft und entschlüsselt sie und schneidet den Bereich zu.
  - Es gibt keine ganze Datei im Speicher.
- **Fetcher:**
  1. Er holt die outboard von irgendeinem Peer.
  2. Danach fragt er die Stücke mit einem Fenster an, höchstens 16 offen pro Peer, über die Peers verteilt.
  3. Zuerst kommt, was der Player gerade braucht. Danach liest er 8 MB vorweg, mehr nicht.
  4. Fehlende Stücke fragt er bei neuen Verbindungen wieder an (wie `wanted()` in `blobstore.ts`).
- **Kein Vorab-Laden:** `prefetchBlobs` (`content.ts:531`) holt `wfile:` **nicht** komplett vorab, höchstens das
  erste Stück für die Vorschau.

### 3. Eigene Spur auf der Leitung (`packages/net/src/session2.ts`)
- **Fähigkeit im hello:** `features: ['neg','files']`. Die neuen Nachrichten gehen nur an Peers, die sie kennen.
- **Neue Nachrichten:**
  - `fwant {root, outboard?, chunks:[i…]}`
  - `fout {root, leaves}`
  - `fchunk {root, i, data}`
  - `fnone {root, chunks}` („habe ich nicht“, damit der Fetcher sofort woanders fragt)
- **Spur:**
  - `fchunk` kommt in eine eigene Ausgangs-Warteschlange.
  - Sync-Nachrichten werden weiter sofort geschrieben.
  - Die Warteschlange schreibt ein Stück und gibt dann die Kontrolle ab (`setTimeout 0`), damit Sync dazwischenkommt.
  - Sie hält an, wenn `write()` `false` liefert, bis `drain` kommt. Beim WebSocket wartet sie, solange
    `bufferedAmount` über 1 MB liegt. Dafür bekommt `PeerStream` ein optionales `pressure()`.
- **Größen:** Ein Stück ist base64 etwa 350 KB. Das liegt unter `MAX_FRAME` (4 MB) und unter dem WebSocket-Limit von
  1 MB, `wspeer.ts` teilt bei 256K Zeichen.
- **Später:** Ein echter zweiter Kanal über Protomux auf Hyperswarm. Nicht nötig für den Launch.

### 4. Speicherknoten (`packages/node/src/storagenode.ts`)
- **Vom Browser:**
  - Ein FileStore pro Konto neben dem BlobStore.
  - Er nimmt Stücke der eigenen Person an (wie `#keep`, `storagenode.ts:324`) und rechnet sie aufs Kontingent
    (512 MB, `QUOTA`) an.
  - Was der Browser hochlädt, schickt `host/net.ts` gleich weiter (wie bei Blobs, `net.ts:93-116`).
- **Für den Browser:**
  - Fehlende Stücke fragt der Knoten im Netz an (wie `#fromOwner`, `storagenode.ts:347`).
  - Ankommende Stücke schiebt er an die Browser-Sitzung weiter.
- **Ausrollen:** Der Speicherknoten auf storage.martl.io muss danach neu ausgerollt werden
  (`apps/server/deploy/pack.ts`; dafür frage ich vorher).

### 5. Desktop: Abspielen mit Range
- **Daemon-Route** `GET /v1/file/<wurzel>?key=…&type=…` (`packages/node/src/api.ts`, gleiche Token-Prüfung):
  - Liest `Range: bytes=a-b` und antwortet mit 206 und `Content-Range`, `Accept-Ranges` und `Content-Length`.
  - Der Inhalt kommt über `fileRange`, gestreamt Stück für Stück.
- **Schema `weave-file:`** in `apps/desktop/src/main.ts`, wie `weave-lens` an Zeile 658 und 673:
  - Rechte: `standard`, `secure`, `stream`, `supportFetchAPI`.
  - Der Handler reicht Range an den Daemon durch.
- **CSP** des Renderers (`renderer/index.html:5`): `media-src … weave-file:`.

### 6. Weave Web: Abspielen mit Range
- **Service Worker** (`apps/web/src/sw.ts`): eine neue Route `/f/<wurzel>?k=…&t=…`.
  - Sie wird vor `answer()` beantwortet, geht nie ins Netz und wird nie gecacht.
  - Sie baut die 206-Antwort selbst.
- **Bytes für den SW:**
  - Die Seite legt einen `MessageChannel` an und gibt einen Port an den SW, den anderen an den Node-Worker.
  - Der SW fragt `{root, key, from, to}` und bekommt einen `ArrayBuffer` als Transferable.
  - Im Worker gibt es dafür eine neue Methode `fileRange` (`worker.ts:393`).
- **CSP** (`apps/web/src/index.html`, `pages.ts`): `media-src 'self'`.
- **Risiko Safari/iOS:** Video aus einem Service Worker mit Range ist bekannt heikel. Safari fragt zuerst
  `bytes=0-1` an, und die Antwort muss genau stimmen. Ich prüfe das auf martls iPhone über „Weave Diagnose“.

### 7. Oberfläche (`apps/desktop/src/renderer/attachments.tsx`, `chat.tsx`, `lib.ts`)
- **Hochladen:**
  - Dateien über 2 MB (und unter 2 GB) gehen über `fileBegin`/`fileAppend`/`fileEnd`, gelesen in `File.slice`-Teilen.
  - Am Chip ist ein Fortschritt zu sehen.
  - Bilder bleiben wie sie sind.
- **Anzeigen:**
  - `MediaAttachment` bekommt für `wfile:` eine URL aus `fileUrl(ref, type)`: Desktop `weave-file://…`,
    Web `/f/…`.
  - `preload="metadata"`, es wird nichts ganz geladen.
  - Speichern holt die Datei in Bereichen.
- **Texte** (de/en): `file.too.big`, `file.too.big.size` und `msg.attach` sagen jetzt 2 GB.
  Neu sind die Fortschrittsanzeige und „noch nicht da“.
- **Ältere Weave-Versionen** sehen die Nachricht ohne Karte. Ein Hinweistext in der Nachricht hilft dort, etwa
  „Video (neues Weave nötig)“.

## Reihenfolge und Auslieferung
1. core-Format und Tests.
2. FileStore, Hochladen und `fileRange`, dazu die Sitzungs-Spur, mit einem Zwei-Knoten-Test.
3. Speicherknoten.
4. Desktop-Route, Schema und Oberfläche.
5. Weave Web: SW und Worker.

**Auslieferung,** jede mit eigenem Go von martl:
- Speicherknoten auf storage.martl.io;
- Weave Web `web-83`;
- Desktop-Release v0.40.0.

Wichtig: Wer das Video in der YC-Gruppe ansehen will, braucht das neue Weave, am Desktop also das Update, im Web
reicht ein Neuladen.

## Verifikation
- **Unit-Tests** in `packages/core/test`:
  - Baum und Wurzel;
  - veränderte, vertauschte oder fehlende Stücke werden abgelehnt;
  - outboard gegen eine falsche Wurzel wird abgelehnt;
  - Bereichsrechnung an den Stückgrenzen.
- **Knoten-Tests** in `packages/node/test`, nach dem Muster der vorhandenen Swarm- und Storage-Tests:
  - Zwei Knoten übertragen 50 MB.
  - Zufällige `fileRange`-Bereiche ergeben dieselben Bytes wie das Original.
  - Ein bösartiger Peer schickt falsche Stücke, und das fällt auf.
  - Während des Transfers bleibt die Latenz eines Sync-Events unter 200 ms.
  - Über den Speicherknoten: Browser-Konto lädt hoch, ein anderer Knoten liest.
- **Daemon-Route:** `curl -H "Range: bytes=…"` mit Token gegen einen Test-Daemon mit temporärem Home liefert 206 und
  die richtigen Bytes.
- **Desktop:** App aus dem Worktree mit temporärem Home starten (Memory „Run the app from a worktree“). Ein 300-MB-Video
  posten, spulen und speichern. Der Sync anderer Nachrichten läuft weiter.
- **Web:** Den dev-web-Harness im Browser-Fenster prüfen, Video abspielen und spulen. Danach auf martls iPhone über
  „Weave Diagnose“: Bildrate, Fehler, Speicher.
- `npm run typecheck`, `npm test` und `check:texts`.
- **Für den Launch:** Das echte Video in einem Test-Raum mit Peterson (Web) und martl (Desktop), erst dann in die
  YC-Gruppe.

## Stand (30.11.2026, Branch `blob-v2`)

Gebaut wie oben, mit drei Abweichungen:
- **Desktop ohne neue Daemon-Route.** Der Hauptprozess beantwortet `weave-file:` selbst. Er liest über die vorhandene RPC
  (`fileRange`, 1 MB je Aufruf).
- **Antworten an den Player halten den ganzen erfragten Bereich**, als Stream, der beim Abspielen nachgelesen wird
  (`rangeStream`). Chromium fragt eine eigene Adresse (weave-file:, Service Worker) nur einmal und hält eine kürzere
  Antwort für das Dateiende.
- **Nur Angesehenes wird nicht ewig behalten** (`keepFetched`): ein Browser behält die letzten 192 MB, ein
  Speicherknoten nur, was gerade zum Browser unterwegs ist. Beides zählt nicht aufs Kontingent. Selbst Hochgeladenes
  bleibt.

Geprüft:
- Unit-Tests: core `files.test.ts`, node `largefiles.test.ts`, die Speicherknoten-Fälle in `storagenode.test.ts`.
- Die Desktop-App aus dem Worktree: 39-MB-Video in 2,6 s gesendet, spielt ab 20 s und ab 75 s, kein Bild verworfen.
- `VIDEO=<mp4> node apps/web/browser-check.ts`: In Teilen gemacht, beim Speicherknoten angekommen, vom Service Worker ab
  15 s abgespielt. Alle 40 Schritte grün.

Offen:
- iPhone/Safari mit echtem Gerät (über „Weave Diagnose“).
- Desktop zu Desktop über das echte DHT mit zwei Rechnern.
- Die Handy-App am Computer (Capacitor) zeigt ein großes Video nur als Karte, ohne Abspielen.
- „Speichern“ eines großen Videos am Desktop (Download über weave-file:) ist ungeprüft.
- Ältere Weave-Versionen zeigen die Nachricht ohne Karte.
- Ein zweiter echter Kanal (Protomux).
