import { Aperture, Clapperboard } from 'lucide-react';
import { FacadePanel } from '../features/facade';
import { MappingPanel } from '../features/mapping';
import { MediaPanel } from '../features/media';
import { SweepPanel } from '../features/sweep';
import { TimelinePanel } from '../features/timeline';
import { Stage,VenuePanel } from '../features/venue';
import { useShow } from './useShow';

export function Workspace() {
  const show=useShow();
  const {clock}=show;
  return <main className="workspace">
    <header className="masthead">
      <div className="masthead-mark"><Aperture aria-hidden="true" size={23}/></div>
      <div className="title-block"><p>F A Ç A D E &nbsp; S T U D I O</p><h1>幕面 <span>建筑投影映射演出台</span></h1></div>
      <div className="masthead-meta"><Clapperboard size={18} aria-hidden="true"/>南立面 · 夜间演出</div>
    </header>
    <div className="console">
      <div className="left-stack">
        <FacadePanel selected={show.surface.id} select={show.selectSurface}/>
        <MediaPanel items={show.artworks} selected={show.artworkId} select={show.setArtwork} importFile={show.importArtwork}/>
      </div>
      <div className="center-stack">
        <Stage surfaces={show.surfaces} view={show.view} layers={show.layers} ambient={show.ambient}
          selected={show.surface.id} mapped={show.region} onSelect={show.selectSurface} playing={clock.playing}/>
        <TimelinePanel time={clock.time} playing={clock.playing} seek={clock.seek} toggle={clock.toggle}
          selected={show.cueId} cues={show.cues} regions={show.regions} artworks={show.artworks}
          choose={show.selectCue} add={show.createCue} edit={show.editCue} remove={show.removeCue} canAdd={!!show.region}/>
      </div>
      <div className="right-stack">
        <MappingPanel surface={show.surface} regions={show.related} current={show.region}
          choose={show.setRegion} add={show.createRegion} edit={show.editRegion}/>
        <VenuePanel view={show.view} shownLight={show.ambient} setView={show.setView}/>
      </div>
    </div>
    <SweepPanel session={show.sweep} inference={show.sweepInfer} plan={show.sweepPlan} checks={show.sweepChecks}
      importFile={show.importSweep} reset={show.resetSweep}/>
    <p className="status" role="status">{show.message}</p>
  </main>;
}
