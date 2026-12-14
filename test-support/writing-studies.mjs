import {selectedArtifact} from '../src/domain.mjs';
import {openWritingExample} from '../src/writing-examples.mjs';
import {WritingCoordinator} from '../src/writing/coordinator.mjs';

async function example(store,kind) {
  const projectId=await openWritingExample(store,kind);
  const p=store.active;
  const {work}=new WritingCoordinator(store).open({projectId});
  const example=p.writingExample.selection;
  return {selected:selectedArtifact(p,'figure'),selection:{...example,projectId,baseDraftId:work.baseDraftId,
    workRev:work.workRev,start:0,end:example.quote.length}};
}
export const bridgeExercise=store=>example(store,'bridge');
export const literatureExercise=store=>example(store,'literature');
