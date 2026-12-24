// ═════════════════════════════════════════════
// Opening a photo and drawing it again at another size. Drawing it leaves every hidden detail behind.
//
//   await Pictures.open(file, kind)              { source, width, height, close() }, the right way up
//   Pictures.draw(picture, width, height)        a canvas
//   await Pictures.encode(canvas, type, quality) a Blob
//   Pictures.biggest(width, height)              how far a photo has to shrink to fit in this browser's canvas (1: it fits)
// ═════════════════════════════════════════════
const Pictures = (function () {
	// ── HEIC, where the browser can't ────────────
	let worker = null, resting = 0, lastId = 0;
	async function openHeic(file) {
		clearTimeout(resting);
		worker = worker || new Worker('assets/js/heic-worker.js');
		const id = ++lastId, bytes = await file.arrayBuffer(), using = worker;
		const rest = () => { clearTimeout(resting); resting = setTimeout(() => { if (worker) worker.terminate(); worker = null; }, 15000); };  // it holds a lot of memory
		try {
			const { width, height, pixels } = await new Promise((done, failed) => {
				using.addEventListener('message', function heard({ data }) {
					if (data.id !== id) return;
					using.removeEventListener('message', heard);
					if (data.problem) failed(new Error(data.problem)); else done(data);
				});
				using.addEventListener('error', () => { worker = null; failed(new Error('Couldn’t start the HEIC reader')); }, { once: true });
				using.postMessage({ id, bytes }, [bytes]);
			});
			const canvas = Object.assign(document.createElement('canvas'), { width, height });
			canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
			return { source: canvas, width, height, close() { canvas.width = canvas.height = 0; } };
		} finally { rest(); }
	}

	async function open(file, kind) {
		const image = new Image(), address = URL.createObjectURL(file);
		image.src = address;
		try {
			await image.decode();
			return { source: image, width: image.naturalWidth, height: image.naturalHeight, close() { URL.revokeObjectURL(address); image.src = ''; } };
		} catch (e) {
			URL.revokeObjectURL(address);
			if (kind === 'heic') return openHeic(file);
			throw e;
		}
	}

	function draw(picture, width, height, background) {
		const canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d');
		if (background) { pen.fillStyle = background; pen.fillRect(0, 0, width, height); }  // a JPG can't be see-through
		pen.imageSmoothingQuality = 'high';
		pen.drawImage(picture.source, 0, 0, width, height);
		return canvas;
	}
	const encode = (canvas, type, quality) => new Promise((done, failed) => canvas.toBlob(blob => {
		canvas.width = canvas.height = 0;  // gives a phone its memory back straight away
		if (blob && blob.type === type) done(blob); else failed(new Error('This browser couldn’t save it'));
	}, type, quality));

	// iPhones have a limit on how big a canvas can be, and draw nothing past it. Try one, and see if a dot stays.
	const tried = new Map();
	function fits(width, height) {
		const size = `${width}x${height}`;
		if (!tried.has(size)) {
			const canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d');
			let works = false;
			try { pen.fillRect(width - 1, height - 1, 1, 1); works = pen.getImageData(width - 1, height - 1, 1, 1).data[3] === 255; } catch (e) {}
			canvas.width = canvas.height = 0;
			tried.set(size, works);
		}
		return tried.get(size);
	}
	function biggest(width, height) {
		if (width * height <= 16000000 || fits(width, height)) return 1;
		return Math.sqrt(16000000 / (width * height));
	}

	return { open, draw, encode, biggest };
})();
