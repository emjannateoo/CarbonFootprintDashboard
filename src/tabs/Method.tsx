import { BYTES_PER_GB, GRID_INTENSITY, KG_CO2_PER_TREE, KWH_PER_GB, RENEWABLE_INTENSITY } from '../../shared/carbon'
import { formatGrams, formatNumber } from '../../shared/format'
import type { Analysis } from '../../shared/types'
import { Icon, PanelHeading } from '../ui'

/** How CarbonScope computes its figures, with the current analysis as a worked example. */
export default function Method({ analysis: a }: { analysis: Analysis | null }) {
  return <section className="method-page tab-panel">
    <div className="result-heading">
      <div><span className="demo-label">Méthode</span><h2>Comment le calcul est fait</h2><p>Le modèle Sustainable Web Design v4, appliqué aux octets mesurés.</p></div>
    </div>

    <article className="panel">
      <PanelHeading number="01" title="Les trois étapes" subtitle="De l’adresse saisie au résultat"/>
      <ol className="method-steps">
        <li><strong>1. Mesurer</strong>La page est ouverte dans Chromium (le moteur de Chrome), sans cache, puis défilée jusqu’en bas. Tous les octets transférés sur le réseau sont comptés : HTML, CSS, JavaScript, images, polices, vidéos, scripts tiers.</li>
        <li><strong>2. Convertir</strong>Les octets deviennent de l’énergie (kWh), puis des émissions (g CO₂e) avec l’intensité carbone de l’électricité. L’hébergeur est vérifié dans l’annuaire de la Green Web Foundation.</li>
        <li><strong>3. Recommander</strong>Les fichiers mesurés sont examinés : code jamais exécuté, fichiers non compressés, images plus grandes que leur affichage, vidéos chargées sans clic. Chaque économie est recalculée avec la même formule.</li>
      </ol>
    </article>

    <article className="panel">
      <PanelHeading number="02" title="La formule" subtitle="Émissions d’une vue de page"/>
      <p className="method-formula">CO₂e par vue (g) = octets ÷ 1 073 741 824 × {formatNumber(KWH_PER_GB, 2)} kWh/Go × {GRID_INTENSITY} g CO₂e/kWh</p>
      <table className="method-table"><tbody>
        <tr><th>Énergie des centres de données</th><td>0,067 kWh/Go</td></tr>
        <tr><th>Énergie des réseaux</th><td>0,072 kWh/Go</td></tr>
        <tr><th>Énergie des appareils des visiteurs</th><td>0,161 kWh/Go</td></tr>
        <tr><th>Total (fonctionnement + fabrication)</th><td>{formatNumber(KWH_PER_GB, 2)} kWh/Go</td></tr>
        <tr><th>Intensité carbone de l’électricité (moyenne mondiale, Ember)</th><td>{GRID_INTENSITY} g CO₂e/kWh</td></tr>
        <tr><th>Hébergeur vert : énergie de fonctionnement des centres de données (0,055 kWh/Go)</th><td>{formatNumber(RENEWABLE_INTENSITY, 1)} g CO₂e/kWh</td></tr>
      </tbody></table>
      <h3>Exemple</h3>
      <p>Une page de 1 Mo : 1/1024 Go × 0,30 × 494 = 0,145 g de CO₂e par vue.</p>
      {a && <>
        <h3>Votre page</h3>
        <p className="method-formula">
          {formatNumber(a.bytes, 0)} octets ÷ {formatNumber(BYTES_PER_GB, 0)} × {a.greenHosting
            ? `(0,245 × ${GRID_INTENSITY} + 0,055 × ${formatNumber(RENEWABLE_INTENSITY, 1)})`
            : `${formatNumber(KWH_PER_GB, 2)} × ${GRID_INTENSITY}`} = {formatGrams(a.estimate.grams)} g CO₂e par vue
        </p>
        <p>Hébergeur {a.greenHosting ? 'vert' : a.greenHosting === false ? 'non vert' : 'non vérifié (compté comme non vert)'} · avec un hébergeur standard : {formatGrams(a.estimate.standardGrams)} g · avec un hébergeur vert : {formatGrams(a.estimate.greenGrams)} g.</p>
      </>}
    </article>

    <article className="panel">
      <PanelHeading number="03" title="Note, comparaison et arbres" subtitle="Les autres indicateurs"/>
      <table className="method-table"><tbody>
        <tr><th>Note A+</th><td>≤ 0,040 g</td></tr>
        <tr><th>Note A</th><td>≤ 0,079 g</td></tr>
        <tr><th>Note B</th><td>≤ 0,145 g</td></tr>
        <tr><th>Note C</th><td>≤ 0,209 g</td></tr>
        <tr><th>Note D</th><td>≤ 0,278 g</td></tr>
        <tr><th>Note E</th><td>≤ 0,359 g</td></tr>
        <tr><th>Note F</th><td>&gt; 0,359 g</td></tr>
      </tbody></table>
      <ul style={{ marginTop: 14 }}>
        <li><b>« Plus propre que X % des pages »</b> : position sur la répartition des pages mesurées par l’HTTP Archive (échelle Digital Carbon Ratings du Sustainable Web Design).</li>
        <li><b>Émissions annuelles</b> = g CO₂e par vue × vues par mois × 12, avec le trafic que vous saisissez.</li>
        <li><b>Arbres</b> = émissions annuelles ÷ {KG_CO2_PER_TREE} kg : un jeune arbre urbain planté et cultivé pendant 10 ans capte 60 kg de CO₂ (US EPA, Greenhouse Gas Equivalencies Calculator).</li>
        <li><b>Après les optimisations</b> : octets de la page moins les économies mesurées de chaque recommandation (sans compter deux fois un même fichier), puis la même formule.</li>
      </ul>
    </article>

    <article className="panel">
      <PanelHeading number="04" title="Limites" subtitle="Ce que le résultat ne dit pas"/>
      <ul>
        <li>Une seule page est mesurée, comme sur Website Carbon et Ecograder : analysez chaque page importante séparément.</li>
        <li>Chaque vue est comptée comme une première visite, sans cache : c’est le cas le plus lourd.</li>
        <li>Pas de connexion, de clic ni d’acceptation des cookies ; les flux continus (WebSocket, streaming) ne sont pas comptés.</li>
        <li>L’intensité carbone est une moyenne mondiale, quel que soit le pays des visiteurs.</li>
        <li>Un résultat de moins de 7 jours est réutilisé pour la même adresse ; « Relancer » force une nouvelle mesure.</li>
      </ul>
      <div className="modal-warning"><Icon name="warning" size={17}/><p>Ces valeurs servent à comparer et prioriser ; elles ne constituent pas un bilan carbone réglementaire.</p></div>
    </article>
  </section>
}
