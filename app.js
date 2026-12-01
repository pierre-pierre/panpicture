import { loadImage, process } from './pipeline.js';

const $ = (id) => document.getElementById(id);
const drop = $('drop');
const statusEl = $('status');
const previews = $('previews');
const saveBtn = $('save');

let resultBlob = null;
let resultName = 'panpicture.png';

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', isError);
}

function show(container, canvas) {
  container.replaceChildren(canvas);
}

async function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    setStatus('Ce fichier n’est pas une image.', true);
    return;
  }
  resultBlob = null;
  saveBtn.hidden = true;
  setStatus('Transformation en cours…');

  try {
    const src = await loadImage(file);
    // Laisse le navigateur afficher le statut avant le calcul (qui bloque le thread)
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    const out = process(src);

    show($('original'), src);
    show($('result'), out);
    previews.hidden = false;

    // Blob préparé à l'avance : sur iOS, navigator.share doit être appelé
    // directement dans le clic, sans attente asynchrone avant.
    resultBlob = await new Promise((r) => out.toBlob(r, 'image/png'));
    resultName = file.name.replace(/\.[^.]+$/, '') + '-panpicture.png';
    saveBtn.hidden = false;
    setStatus('');
  } catch (err) {
    console.error(err);
    setStatus('Impossible de lire cette image (format non pris en charge par le navigateur ?).', true);
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function save() {
  if (!resultBlob) return;
  const file = new File([resultBlob], resultName, { type: 'image/png' });
  const isMobile = matchMedia('(pointer: coarse)').matches;

  // Sur mobile, la feuille de partage permet « Enregistrer l'image » dans la galerie.
  if (isMobile && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // l'utilisateur a annulé
    }
  }
  download(resultBlob, resultName);
}

// Zone de dépôt (desktop) + tuiles « Prendre une photo » / « Choisir une image » (mobile)
document.querySelectorAll('input[type=file]').forEach((input) =>
  input.addEventListener('change', () => {
    handleFile(input.files[0]);
    input.value = ''; // permet de re-sélectionner le même fichier
  }));
saveBtn.addEventListener('click', save);

// Glisser-déposer (desktop)
['dragenter', 'dragover'].forEach((ev) =>
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) =>
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
