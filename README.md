# ImageQR

Browser-only Angular app that encodes images into QR code sets and reconstructs them locally.

## Features

- **Binary Chunk Mode** — exact original-file reconstruction with zlib compression and SHA-256 verification
- **Image Tile Mode** — grid tiling with secondary chunking for oversized tile payloads
- QR gallery with individual, ZIP, and printable PDF downloads
- Multi-file QR upload, random-order decode, duplicate/missing detection, multi-session handling
- Cream + navy utility UI (Bootstrap 5 + custom CSS)

## Stack

Angular 19, TypeScript, Bootstrap 5, `qrcode`, `jsQR`, `JSZip`, `fflate`, `jspdf`, Web Crypto, Canvas

## Scripts

```bash
npm start          # http://localhost:4200
npm run build      # production build
npm test           # Karma unit tests
```

## Privacy

All encoding, decoding, and reconstruction happen in the browser. No backend and no uploads.
