(function () {
	const $ = id => document.getElementById(id);
	const el = (tag, set, ...inside) => { const made = Object.assign(document.createElement(tag), set); made.append(...inside); return made; };
	const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
	const picked = name => document.querySelector(`[name="${name}"]:checked`).value;
	const ABOUT = { location: 'location', date: 'date', camera: 'camera', person: 'names', other: 'other notes' };
	const QUALITY = { best: 0.95, good: 0.82, small: 0.6 };
	const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5.5M14 11v5.5"/></svg>';

	// { file, details, width, height, preview, problem, result: { blob, name, width, height, left }, card }
	let photos = [], busy = 0, round = 0;  // round: goes up when the choices change, so work that's under way stops

	// ── Taking photos in ─────────────────────────
	async function add(files) {
		const added = files.map(file => ({ file, card: el('li', { className: 'photo' }) }));
		photos.push(...added);
		added.forEach(photo => { $('photos').append(photo.card); showPhoto(photo); });
		busy++;
		show();
		for (const photo of added) {
			if (!photos.includes(photo)) continue;  // removed while it waited
			try {
				photo.details = Details.read(new Uint8Array(await photo.file.arrayBuffer()));
				if (!photo.details.kind) throw new Error('Not a photo');
				const picture = await Pictures.open(photo.file, photo.details.kind), side = Math.min(picture.width, picture.height);
				photo.width = picture.width;
				photo.height = picture.height;
				const square = Object.assign(document.createElement('canvas'), { width: 144, height: 144, className: 'preview' }), pen = square.getContext('2d');
				pen.imageSmoothingQuality = 'high';
				pen.drawImage(picture.source, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 144, 144);
				photo.preview = square;
				picture.close();
			} catch (e) {
				photo.problem = photo.details && photo.details.kind ? 'This browser can’t open it.' : 'This isn’t a kind of photo it can open. JPG, HEIC, PNG and WebP work.';
			}
			showPhoto(photo);
			show();
		}
		busy--;
		show();
	}
	const usable = () => photos.filter(photo => !photo.problem);

	// ── Cleaning ─────────────────────────────────
	function wantedSide() {
		const size = picked('size');
		if (size === 'original') return Infinity;
		if (size !== 'own') return Number(size);
		const typed = Number($('own-size').value);
		return Number.isInteger(typed) && typed >= 16 && typed <= 20000 ? typed : null;
	}

	async function cleanOne(photo, longest, quality, pngToJpg) {
		const { kind } = photo.details, scale = Math.min(1, longest / Math.max(photo.width, photo.height)), asPng = kind === 'png' && !pngToJpg;
		// The JPG as it was, with only its details taken out
		const stripped = async () => { const bytes = Details.strip(new Uint8Array(await photo.file.arrayBuffer())); return bytes && { blob: new Blob([bytes], { type: 'image/jpeg' }), width: photo.width, height: photo.height }; };
		if (kind === 'jpg' && scale === 1 && quality === 'best') { const same = await stripped(); if (same) return same; }

		const picture = await Pictures.open(photo.file, kind);
		try {
			const size = Math.min(scale, Pictures.biggest(photo.width * scale, photo.height * scale) * scale);
			const width = Math.max(1, Math.round(photo.width * size)), height = Math.max(1, Math.round(photo.height * size));
			let blob = await Pictures.encode(Pictures.draw(picture, width, height, asPng ? '' : '#fff'), asPng ? 'image/png' : 'image/jpeg', QUALITY[quality]);
			if (!asPng) { const bytes = Details.strip(new Uint8Array(await blob.arrayBuffer())); if (bytes) blob = new Blob([bytes], { type: 'image/jpeg' }); }  // some browsers add notes of their own
			// A photo that was already squeezed hard can come out bigger. Then the original is better.
			if (kind === 'jpg' && size === 1 && blob.size >= photo.file.size) { const same = await stripped(); if (same) return same; }
			return { blob, width, height, limited: size < scale };
		} finally { picture.close(); }
	}

	async function clean() {
		const longest = wantedSide();
		if (longest === null) { $('own-size').classList.add('bad'); $('own-size').focus(); $('status').textContent = 'Type how many pixels the longest side should be, like 2000.'; return; }
		const mine = ++round, quality = picked('quality'), pngToJpg = $('png-to-jpg').checked;
		busy++;
		show();
		for (const photo of usable()) {
			if (mine !== round) break;
			try {
				$('status').textContent = `Cleaning ${usable().indexOf(photo) + 1} of ${usable().length}…`;
				const result = await cleanOne(photo, longest, quality, pngToJpg);
				if (mine !== round) break;
				result.left = Details.read(new Uint8Array(await result.blob.arrayBuffer())).found;  // look again, to be sure
				photo.result = result;
			} catch (e) { photo.problem = 'Something went wrong with this one, so it wasn’t cleaned.'; }
			showPhoto(photo);
		}
		busy--;
		show();
	}
	// The choices changed, so what's been cleaned doesn't match them any more
	function startOver() {
		round++;
		for (const photo of photos) if (photo.result) { delete photo.result; showPhoto(photo); }
		show();
	}

	// ── What comes out ───────────────────────────
	function results() {
		const done = photos.filter(photo => photo.result), plain = $('plain-names').checked;
		const names = Files.ownNames(done.map(({ file, result }, i) => (plain ? `photo-${i + 1}` : file.name.replace(/\.[^.]*$/, '') || 'photo') + (result.blob.type === 'image/png' ? '.png' : '.jpg')));
		return done.map(({ result }, i) => ({ name: names[i], blob: result.blob }));
	}

	// ── The page ─────────────────────────────────
	const subjects = found => Object.keys(ABOUT).filter(about => found.some(each => each.about === about)).map(about => ABOUT[about]).join(', ');
	const measure = (width, height, bytes) => `${width} × ${height}, ${Files.size(bytes)}`;

	function showPhoto(photo) {
		const { file, details, preview, problem, result, card } = photo, wasOpen = card.querySelector('details')?.open;
		const remove = el('button', { type: 'button', className: 'icon-btn', innerHTML: BIN, onclick: () => { photos = photos.filter(each => each !== photo); card.remove(); show(); } });
		remove.setAttribute('aria-label', `Remove ${file.name}`);
		const about = el('div', { className: 'photo-about' }, el('b', { textContent: file.name }));
		if (problem) about.append(el('p', { className: 'problem', textContent: problem }));
		else if (!photo.width) about.append(el('p', { className: 'muted', textContent: 'Reading it…' }));
		else {
			about.append(el('p', { className: 'muted', textContent: measure(photo.width, photo.height, file.size) }));
			if (result) about.append(el('p', { textContent: `Now ${measure(result.width, result.height, result.blob.size)}` }));
			if (result && result.limited) about.append(el('p', { className: 'muted', textContent: 'That’s the biggest this browser can make.' }));
			const { found } = details;
			if (result && result.left.length) about.append(el('p', { className: 'problem', textContent: `Still in it: ${subjects(result.left)}.` }));
			if (!found.length) about.append(el('p', { textContent: 'No hidden details.' }));
			else about.append(el('details', { className: 'found', open: wasOpen === undefined ? photos.length === 1 : wasOpen },
				el('summary', {}, result ? 'Taken out: ' : 'Hidden in it: ', el('b', { textContent: subjects(found) })),
				el('dl', {}, ...found.map(({ name, value }) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value }))))));
		}
		card.replaceChildren(preview || el('div', { className: 'preview blank' }), about, remove);
	}

	function show() {
		const ready = usable(), done = photos.filter(photo => photo.result), allDone = ready.length > 0 && done.length === ready.length;
		$('choose').textContent = photos.length ? 'Add more' : 'Choose photos';
		$('choose').classList.toggle('main', !photos.length);
		$('options').hidden = !photos.length;
		$('png-row').hidden = !ready.some(photo => photo.details && photo.details.kind === 'png');
		$('own-row').hidden = picked('size') !== 'own';
		$('clean').hidden = allDone;
		$('clean').disabled = busy > 0 || !ready.length;
		$('clean').textContent = `Clean ${count(ready.length, 'photo')}`;
		const files = allDone && !busy ? results() : [];
		$('download').hidden = !files.length;
		$('share').hidden = !files.length || !Files.canShare(files);
		$('download').classList.toggle('main', $('share').hidden);  // on a phone, sharing is how they get into Photos
		$('download').textContent = files.length > 1 ? 'Download as a .zip' : 'Download';
		if (busy) return;
		const placed = ready.filter(photo => photo.details.found.some(({ about }) => about === 'location')).length;
		const before = done.reduce((total, photo) => total + photo.file.size, 0), after = done.reduce((total, photo) => total + photo.result.blob.size, 0);
		$('status').textContent = !ready.length ? ''
			: allDone ? `${count(done.length, 'photo')} cleaned. ${Files.size(before)} is now ${Files.size(after)}.`
			: placed ? (ready.length === 1 ? 'This photo says where it was taken.' : `${placed} of ${ready.length} photos ${placed === 1 ? 'says' : 'say'} where ${placed === 1 ? 'it was' : 'they were'} taken.`)
			: ready.some(photo => photo.details.found.length) ? 'No locations, but there are other hidden details.' : 'No hidden details to take out.';
	}

	Files.choose($('choose'), $('files'), add);
	Files.drop(add);
	$('clean').addEventListener('click', clean);
	$('clear').addEventListener('click', () => { round++; photos = []; $('photos').replaceChildren(); show(); });
	$('download').addEventListener('click', () => Files.saveAll(results(), 'photos.zip'));
	$('share').addEventListener('click', () => Files.share(results()).catch(() => { $('status').textContent = 'Couldn’t share them from here. Download them instead.'; }));
	// The size box isn't here: it has its own below, and Safari sends its change late, after Clean has run
	$('options').addEventListener('change', e => { if (e.target !== $('plain-names') && e.target !== $('own-size')) startOver(); });
	$('own-size').addEventListener('input', () => { $('own-size').classList.remove('bad'); startOver(); });
	show();
})();
