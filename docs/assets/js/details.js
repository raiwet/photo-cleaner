// ═════════════════════════════════════════════
// The details hidden in a photo's file: finding them, and taking them out of a JPG.
// Nothing in this part touches the page.
//
//   Details.read(bytes)   { kind, turned, found }
//                           kind    'jpg', 'png', 'webp', 'heic', or '' if it's none of those
//                           turned  how the camera was held, 1 to 8 (the photo is stored on its side, with a note to turn it)
//                           found   [{ about, name, value }], about being location, date, camera, person or other
//   Details.strip(bytes)  a JPG with none of them, its picture untouched. null if it isn't a JPG it can follow.
// ═════════════════════════════════════════════
const Details = (function () {
	const text = (bytes, start = 0, end = bytes.length) => { let out = ''; for (let i = start; i < Math.min(end, bytes.length); i++) out += String.fromCharCode(bytes[i]); return out; };
	const starts = (bytes, at, words) => { for (let i = 0; i < words.length; i++) if (bytes[at + i] !== words.charCodeAt(i)) return false; return true; };
	function find(bytes, words, from = 0) {
		for (let at = bytes.indexOf(words.charCodeAt(0), from); at !== -1; at = bytes.indexOf(words.charCodeAt(0), at + 1)) if (starts(bytes, at, words)) return at;
		return -1;
	}

	function kindOf(bytes) {
		if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
		if (starts(bytes, 1, 'PNG')) return 'png';
		if (starts(bytes, 0, 'RIFF') && starts(bytes, 8, 'WEBP')) return 'webp';
		if (starts(bytes, 4, 'ftyp') && /heic|heix|hevc|heim|heis|mif1|msf1|avif/.test(text(bytes, 8, 40))) return 'heic';  // AVIF is laid out the same way
		return '';
	}

	// ── EXIF: the camera's notes. It's a small TIFF file: lists of numbered tags. ──
	function readExif(bytes, start, note) {
		const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.length - start), little = view.getUint16(0) === 0x4949;
		const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
		const u16 = at => view.getUint16(at, little), u32 = at => view.getUint32(at, little);
		function value(at) {
			const type = u16(at + 2), count = u32(at + 4), size = (SIZES[type] || 1) * count, from = size > 4 ? u32(at + 8) : at + 8;
			if (from + size > view.byteLength) return null;
			if (type === 2) return new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + from, count)).split('\0')[0].trim();
			if (type === 1 || type === 7) return new Uint8Array(view.buffer, view.byteOffset + from, count);
			const one = i => type === 3 ? u16(from + i * 2) : type === 5 ? u32(from + i * 8) / u32(from + i * 8 + 4) : type === 10 ? view.getInt32(from + i * 8, little) / view.getInt32(from + i * 8 + 4, little) : u32(from + i * 4);
			const all = Array.from({ length: Math.min(count, 16) }, (_, i) => one(i));
			return all.length === 1 ? all[0] : all;
		}
		// A list of tags, as { number: value }, and where the next list starts
		function tags(at) {
			const found = {};
			if (!at || at + 2 > view.byteLength) return { found, next: 0 };
			const count = u16(at);
			for (let i = 0; i < count && at + 14 + i * 12 <= view.byteLength; i++) { const tag = at + 2 + i * 12, read = value(tag); if (read !== null) found[u16(tag)] = read; }
			const end = at + 2 + count * 12;
			return { found, next: end + 4 <= view.byteLength ? u32(end) : 0 };
		}
		const { found: main, next } = tags(u32(4)), { found: photo } = tags(main[0x8769]), { found: gps } = tags(main[0x8825]);
		const words = given => typeof given === 'string' ? given : '';
		const date = given => words(given).replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3').replace(/^0000.*/, '');

		const degrees = (parts, side) => { const [d, m = 0, s = 0] = [].concat(parts), size = d + (m || 0) / 60 + (s || 0) / 3600; return /[SW]/i.test(side) ? -size : size; };
		if (gps[2] !== undefined && gps[4] !== undefined) {
			const place = [degrees(gps[2], gps[1]), degrees(gps[4], gps[3])];
			if (place.every(Number.isFinite)) note('location', 'Location', place.map(number => number.toFixed(5)).join(', '));
		}
		if (Number.isFinite(gps[6])) note('location', 'Height above sea level', `${Math.round(gps[5] && gps[5][0] === 1 ? -gps[6] : gps[6])} m`);
		if (Number.isFinite(gps[17])) note('location', 'Direction it was facing', `${Math.round(gps[17])}°`);

		const taken = date(photo[0x9003]) || date(photo[0x9004]);
		note('date', 'Taken', taken && [taken, words(photo[0x9011])].filter(Boolean).join(' '));
		if (date(main[0x0132]) !== taken) note('date', 'Last changed', date(main[0x0132]));

		const make = words(main[0x010f]), model = words(main[0x0110]);
		note('camera', 'Camera', model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim());
		note('camera', 'Lens', words(photo[0xa434]));
		note('camera', 'Camera serial number', words(photo[0xa431]));
		note('camera', 'Lens serial number', words(photo[0xa435]));
		const speed = photo[0x829a], settings = [speed > 0 && (speed < 0.5 ? `1/${Math.round(1 / speed)} s` : `${speed} s`), photo[0x829d] > 0 && `f/${Math.round(photo[0x829d] * 10) / 10}`, photo[0x8827] > 0 && `ISO ${[].concat(photo[0x8827])[0]}`].filter(Boolean);
		note('camera', 'Settings', settings.join(', '));
		if (photo[0x927c]) note('camera', 'Maker’s own notes', 'Yes');
		note('camera', 'Software', words(main[0x0131]));

		const wide = given => given && given.length ? new TextDecoder('utf-16le').decode(given).split('\0')[0].trim() : '';
		note('person', 'Owner', words(photo[0xa430]));
		note('person', 'Photographer', words(main[0x013b]) || wide(main[0x9c9d]));
		note('person', 'Copyright', words(main[0x8298]));
		note('other', 'Description', words(main[0x010e]) || wide(main[0x9c9b]) || wide(main[0x9c9c]));
		const comment = photo[0x9286] instanceof Uint8Array ? photo[0x9286].slice(8).filter(byte => byte > 31) : [];
		note('other', 'Comment', text(comment, 0, 200).trim());
		if (next && tags(next).found[0x0201]) note('other', 'A small preview', 'Yes');
		return main[0x0112] >= 1 && main[0x0112] <= 8 ? main[0x0112] : 1;
	}

	// XMP: notes from editing apps, as text
	function readXmp(xmp, note) {
		const point = name => { const found = xmp.match(new RegExp(`exif:${name}(?:="|>)([^"<]+)`)); return found && found[1]; };
		if (point('GPSLatitude') && point('GPSLongitude')) note('location', 'Location, in the editing notes', `${point('GPSLatitude')}, ${point('GPSLongitude')}`);
		note('other', 'Editing notes', 'Yes');
	}

	// ── JPG: a row of labelled pieces, then the picture ──
	// [{ mark, start, end }] for each piece, and where the file's picture ends. null if it doesn't add up.
	function pieces(bytes) {
		const list = [];
		let at = 2;
		for (;;) {
			while (bytes[at] === 0xff && bytes[at + 1] === 0xff) at++;  // padding
			if (at + 1 >= bytes.length || bytes[at] !== 0xff) return null;
			const mark = bytes[at + 1];
			if (mark === 0xd9) return { list, end: at + 2 };
			if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd7)) { at += 2; continue; }
			const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
			if (end > bytes.length || end < at + 4) return null;
			list.push({ mark, start: at, end });
			at = end;
			if (mark !== 0xda) continue;
			// The picture itself runs until the next label that isn't part of it
			for (;;) {
				at = bytes.indexOf(0xff, at);
				if (at === -1 || at + 1 >= bytes.length) return null;
				const next = bytes[at + 1];
				if (next === 0 || (next >= 0xd0 && next <= 0xd7)) at += 2; else if (next === 0xff) at++; else break;
			}
			list[list.length - 1].end = at;
		}
	}
	const isColours = (bytes, { mark, start }) => mark === 0xe2 && starts(bytes, start + 4, 'ICC_PROFILE\0');  // how to show the colours: worth keeping, and it says nothing about you

	function readJpg(bytes, note) {
		const found = pieces(bytes);
		let turned = 1;
		for (const piece of found ? found.list : []) {
			const inside = piece.start + 4;
			if (piece.mark === 0xe1 && starts(bytes, inside, 'Exif\0\0')) turned = readExif(bytes.subarray(0, piece.end), inside + 6, note);
			else if (piece.mark === 0xe1 && starts(bytes, inside, 'http://ns.adobe.com/xap')) readXmp(text(bytes, inside, piece.end), note);
			else if (piece.mark === 0xe2 && starts(bytes, inside, 'MPF\0')) note('other', 'Extra pictures (HDR, depth or a preview)', 'Yes');
			else if (piece.mark === 0xed) note('other', 'Caption and credits', 'Yes');
			else if (piece.mark === 0xeb) note('other', 'Content credentials', 'Yes');
			else if (piece.mark === 0xfe) note('other', 'Comment', text(bytes, inside, Math.min(piece.end, inside + 200)).replace(/[^\x20-\x7e]/g, '').trim());
			else if (piece.mark > 0xe2 && piece.mark < 0xee) note('other', 'Notes from an app', 'Yes');
		}
		if (found && find(bytes.subarray(found.end), 'ftyp') !== -1) note('other', 'A short video (a motion photo)', 'Yes');
		return turned;
	}

	// The camera's note to turn the picture, and nothing else
	const turnNote = turned => new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turned, 0, 0, 0, 0, 0, 0]);

	function strip(bytes) {
		const found = kindOf(bytes) === 'jpg' && pieces(bytes);
		if (!found) return null;
		const { turned } = read(bytes), kept = [bytes.subarray(0, 2)];
		if (turned > 1) kept.push(turnNote(turned));
		for (const piece of found.list) {
			// Notes are pieces e0 to ef, and fe. e0 and ee say how to read the picture.
			const isNote = piece.mark === 0xfe || (piece.mark > 0xe0 && piece.mark < 0xee) || piece.mark === 0xef || (piece.mark === 0xe0 && !starts(bytes, piece.start + 4, 'JFIF\0'));
			if (!isNote || isColours(bytes, piece)) kept.push(bytes.subarray(piece.start, piece.end));
		}
		kept.push(new Uint8Array([0xff, 0xd9]));
		const out = new Uint8Array(kept.reduce((total, part) => total + part.length, 0));
		let at = 0;
		for (const part of kept) { out.set(part, at); at += part.length; }
		return out;
	}

	// ── The others ───────────────────────────────
	function readPng(bytes, note) {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
		let turned = 1;
		for (let at = 8; at + 12 <= bytes.length;) {
			const length = view.getUint32(at), name = text(bytes, at + 4, at + 8), inside = at + 8, end = inside + length;
			if (end > bytes.length) break;
			if (name === 'eXIf') turned = readExif(bytes.subarray(0, end), inside, note);
			else if (name === 'iTXt' && starts(bytes, inside, 'XML:com.adobe.xmp')) readXmp(text(bytes, inside, end), note);
			else if (/^(tEXt|iTXt|zTXt)$/.test(name)) { const [label, ...rest] = text(bytes, inside, Math.min(end, inside + 300)).split('\0'); note(/time|date/i.test(label) ? 'date' : 'other', label, name === 'tEXt' ? rest.join(' ').trim() : 'Yes'); }
			else if (name === 'tIME') note('date', 'Last changed', `${view.getUint16(inside)}-${[2, 3].map(i => String(bytes[inside + i]).padStart(2, '0')).join('-')}`);
			at = end + 4;
		}
		return turned;
	}
	function readWebp(bytes, note) {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
		let turned = 1;
		for (let at = 12; at + 8 <= bytes.length;) {
			const name = text(bytes, at, at + 4), length = view.getUint32(at + 4, true), inside = at + 8, end = Math.min(inside + length, bytes.length);
			if (name === 'EXIF') turned = readExif(bytes.subarray(0, end), starts(bytes, inside, 'Exif\0\0') ? inside + 6 : inside, note);
			if (name === 'XMP ') readXmp(text(bytes, inside, end), note);
			at = inside + length + length % 2;
		}
		return turned;
	}
	// HEIC keeps its notes as items somewhere in the file, so look for how they start
	function readHeic(bytes, note) {
		for (const start of ['Exif\0\0MM\0*', 'Exif\0\0II*\0', '\0\0\0\0MM\0*', '\0\0\0\0II*\0']) {
			const at = find(bytes, start);
			if (at === -1) continue;
			readExif(bytes, at + start.length - 4, note);
			break;
		}
		const xmp = find(bytes, '<x:xmpmeta');
		if (xmp !== -1) readXmp(text(bytes, xmp, xmp + 65536).split('</x:xmpmeta>')[0], note);
		return 1;  // it's turned by the picture's own settings, not by EXIF
	}

	function read(bytes) {
		const kind = kindOf(bytes), found = [];
		const note = (about, name, value) => { if (value) found.push({ about, name, value }); };
		let turned = 1;
		// A damaged note shouldn't stop the rest: say what was found before it
		try { turned = ({ jpg: readJpg, png: readPng, webp: readWebp, heic: readHeic })[kind]?.(bytes, note) || 1; } catch (e) { note('other', 'Notes it couldn’t read', 'Yes'); }
		return { kind, turned, found };
	}

	return { read, strip };
})();
