import 'molstar/lib/mol-plugin-ui/skin/light.scss';
import './style.css';
import { fetchAlphaFold, fetchFeatures, fetchVep } from './api';
import { explain, placeOnProtein } from './explain';
import { parseVariant, AA_NAME } from './parse';
import { showVariant } from './viewer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('search');
const input = $<HTMLInputElement>('variant');
const status = $('status');
const panel = $('panel');
const viewerEl = $('viewer');

function setStatus(msg: string, isError = false) {
  status.textContent = msg;
  status.className = isError ? 'status error' : 'status';
}

async function run(query: string) {
  panel.innerHTML = '';
  try {
    const v = parseVariant(query);
    setStatus(`Asking Ensembl about ${v.gene} ${v.label}…`);
    const vep = await fetchVep(v).catch((e: Error) => {
      if (/does not match input sequence/.test(e.message)) {
        throw new Error(`Position ${v.pos} in ${v.gene}'s main protein isn't ${AA_NAME[v.ref]}. Check the numbering: some older ` +
          'papers count differently (sickle cell is E6V in old numbering but E7V today, because the first building block is now counted).');
      }
      throw e;
    });

    if (vep.consequence !== 'missense_variant') {
      // Truncating card and lost-section view come in the next slice (decision 3).
      panel.innerHTML = `<h2>${v.gene} ${v.label}</h2>
        <p>Ensembl classifies this as <b>${vep.consequence.replace(/_/g, ' ')}</b>. This first prototype only
        highlights single-letter swaps (missense changes). A card for changes that cut the protein short is coming next.</p>`;
      setStatus('');
      return;
    }

    setStatus('Fetching the 3D shape from AlphaFold and known important regions from UniProt…');
    const [af, uni] = await Promise.all([fetchAlphaFold(vep.uniprot), fetchFeatures(vep.uniprot)]);

    const seqRes = af.sequence[v.pos - af.sequenceStart];
    if (seqRes !== v.ref) {
      throw new Error(`Position ${v.pos} in ${v.gene}'s main protein is ${AA_NAME[seqRes] ?? seqRes}, not ${AA_NAME[v.ref]}. ` +
        'Check the numbering (some older papers count differently, e.g. sickle cell is E6V in old numbering but E7V today).');
    }

    const place = placeOnProtein(v.pos, uni.features);
    const sentences = explain(v, af.description, vep, place);
    const lowConfidence = af.globalPlddt < 70;

    panel.innerHTML = `
      <h2>${v.gene} ${v.label}</h2>
      ${sentences.map(s => `<p>${s}</p>`).join('')}
      ${lowConfidence ? '<p class="note">AlphaFold is only moderately confident about this protein\'s overall shape, so treat the 3D picture as a sketch.</p>' : ''}
      <dl class="facts">
        <dt>AlphaMissense</dt><dd>${vep.alphaMissense ? `${vep.alphaMissense.score.toFixed(3)} (${vep.alphaMissense.cls.replace(/_/g, ' ')})` : 'no score'}</dd>
        <dt>ClinVar</dt><dd>${vep.clinvar.length ? vep.clinvar.join(', ').replace(/_/g, ' ') : 'no reports'}</dd>
        <dt>Protein</dt><dd><a href="https://www.uniprot.org/uniprotkb/${vep.uniprot}" target="_blank" rel="noopener">${vep.uniprot}</a>
          · <a href="https://alphafold.ebi.ac.uk/entry/${vep.uniprot}" target="_blank" rel="noopener">AlphaFold model</a></dd>
        ${vep.rsid ? `<dt>Variant ID</dt><dd><a href="https://www.ncbi.nlm.nih.gov/snp/${vep.rsid}" target="_blank" rel="noopener">${vep.rsid}</a></dd>` : ''}
      </dl>
      <p class="disclaimer">For learning only. This is not medical advice and can't tell you about your own health.</p>`;

    setStatus('Drawing the structure…');
    await showVariant(viewerEl, { cifUrl: af.cifUrl, pos: v.pos, label: v.label, region: place.region });
    setStatus('');
  } catch (e) {
    setStatus((e as Error).message, true);
  }
}

form.addEventListener('submit', ev => { ev.preventDefault(); run(input.value); });
document.querySelectorAll<HTMLButtonElement>('[data-variant]').forEach(btn =>
  btn.addEventListener('click', () => { input.value = btn.dataset.variant!; run(btn.dataset.variant!); }));

const fromUrl = new URLSearchParams(location.search).get('v');
if (fromUrl) { input.value = fromUrl; run(fromUrl); }
