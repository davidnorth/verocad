import './styles.css';

const app = document.querySelector<HTMLDivElement>('#app');

if (app) {
  app.innerHTML = `
    <main class="placeholder">
      <h1>Verocad</h1>
      <p>Stripboard layout tool — foundation scaffold. The board view arrives in the next phase.</p>
    </main>
  `;
}
