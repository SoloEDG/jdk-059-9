import { useMemo, useState } from 'react';
import type { Cue,Region } from '../shared/document';
import { facade, visibleStructure } from '../features/facade';
import { initialRegions, newRegion } from '../features/mapping';
import { library, loadArtwork } from '../features/media';
import { inferSweep, initialSweepSession, parseSweepSession, planRehearsal, verifyRehearsal } from '../features/sweep';
import { addCue, initialCues, layersAt, lightAt, lightTrack, useClock } from '../features/timeline';
import { initialView } from '../features/venue';
import { clamp } from '../shared/numeric';

export function useShow() {
  const clock=useClock();
  const [surfaceId, setSurface]=useState('wall');
  const [regionId,setRegion]=useState('wall-pattern');
  const [artworkId,setArtwork]=useState('tide');
  const [cueId,setCue]=useState('');
  const [regions,setRegions]=useState(initialRegions);
  const [cues,setCues]=useState(initialCues);
  const [artworks,setArtworks]=useState(library);
  const [view,setView]=useState(initialView);
  const [message,setMessage]=useState('');
  const [sweep,setSweep]=useState(initialSweepSession);
  const sweepInfer=useMemo(()=>inferSweep(sweep),[sweep]);
  const sweepPlan=useMemo(()=>planRehearsal(sweep,sweepInfer),[sweep,sweepInfer]);
  const sweepChecks=useMemo(()=>verifyRehearsal(sweep,sweepPlan),[sweep,sweepPlan]);
  const surface=facade.find(item=>item.id===surfaceId)!;
  const related=regions.filter(item=>item.surfaceId===surfaceId);
  const region=related.find(item=>item.id===regionId);
  const surfaces=visibleStructure(view.blocker);
  const ambient=clamp(view.ambient+lightAt(lightTrack,clock.time),0,1);
  function selectSurface(id:string) {
    setSurface(id);
    setRegion(regions.find(item=>item.surfaceId===id)?.id??'');
  }
  function createRegion() {
    const item=newRegion(surface);
    setRegions(list=>[...list,item]);
    setRegion(item.id);
    setView(current=>({...current,outlines:true}));
    setMessage('已添加 '+item.name);
  }
  function editRegion(item:Region) {
    setRegions(list=>list.map(region=>region.id===item.id?item:region));
  }
  function selectCue(cue:Cue) {
    const target=regions.find(item=>item.id===cue.regionId);
    if (!target) return;
    setCue(cue.id);
    setSurface(target.surfaceId);
    setRegion(target.id);
    setArtwork(cue.artworkId);
    clock.pause();
    clock.seek(Math.min(cue.end-.01,cue.start+Math.max(.05,cue.fade/2)));
  }
  function createCue() {
    if(!region) return;
    const item=addCue(region,artworkId,clock.time);
    setCues(list=>[...list,item]);
    selectCue(item);
    setMessage('已插入提示');
  }
  function editCue(item:Cue) {
    setCues(list=>list.map(cue=>cue.id===item.id?item:cue));
  }
  function removeCue(item:Cue) {
    setCues(list=>list.filter(cue=>cue.id!==item.id));
    setCue('');
    setMessage('已移除提示');
  }
  async function importArtwork(file:File) {
    try {
      const item=await loadArtwork(file);
      setArtworks(list=>[...list,item]);
      setArtwork(item.id);
      setMessage('已导入 '+item.name);
    } catch(error) {
      setMessage(error instanceof Error?error.message:'图片无法导入。');
    }
  }
  async function importSweep(file:File) {
    try {
      const session=parseSweepSession(await file.text());
      setSweep(session);
      setMessage('已导入扫片 · '+session.wall);
    } catch(error) {
      setMessage(error instanceof Error?error.message:'扫片无法导入。');
    }
  }
  function resetSweep() {
    setSweep(initialSweepSession);
    setMessage('已恢复示例扫片。');
  }
  return {
    clock,surface,related,region,cueId,artworkId,cues,regions,artworks,view,setView,
    surfaces,ambient,layers:layersAt(cues,regions,artworks,clock.time),message,
    sweep,sweepInfer,sweepPlan,sweepChecks,
    selectSurface,setRegion,setArtwork,createRegion,editRegion,selectCue,createCue,editCue,removeCue,importArtwork,
    importSweep,resetSweep,
  };
}
