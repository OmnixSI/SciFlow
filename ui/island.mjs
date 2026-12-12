import { islandMarkup, tickIsland } from './island-widget.mjs';

const host = document.querySelector('#float');
function paint(state) {
  if (!state) return;
  document.body.dataset.material = state.material;
  const focus=document.activeElement?.dataset;
  host.innerHTML = islandMarkup(state,state.expanded,true);
  if (focus?.island) {
    [...host.querySelectorAll('[data-island]')].find(b=>b.dataset.island===focus.island &&
      b.dataset.value===focus.value)?.focus({preventScroll:true});
  }
}
const run = async (op,value)=>paint(await window.progress.action(op,value));
host.addEventListener('click',event=>{
  const target=event.target.closest('button[data-island]');
  if (target) run(target.dataset.island,target.dataset.value);
});
document.addEventListener('keydown',event=>{
  if (event.key==='Escape') run(host.querySelector('.is-expanded')?'expand':'attach');
});
window.progress.subscribe(paint);
setInterval(()=>tickIsland(host),1000);
await run('init');
