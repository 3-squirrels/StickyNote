// A tab occupies 40px. The two 4px margins belong to the edge, not each tab.
const pitch=40
const bottom=height=>Math.max(0,height-8-pitch)

function nearest(top,occupied,limit) {
  const sorted=occupied.slice().sort((a,b)=>a-b)
  let start=0, best
  for(const next of [...sorted,limit+pitch]){
    const end=Math.min(limit,next-pitch)
    if(start<=end){
      const candidate=Math.max(start,Math.min(end,top))
      if(best==null||Math.abs(candidate-top)<Math.abs(best-top))best=candidate
    }
    start=next+pitch
  }
  // Crowded edges can scroll. Never move a neighbour to make space.
  return best??sorted.at(-1)+pitch
}

export function bookmarkPositions(notes,position,height) {
  const limit=bottom(height)
  if(!position||typeof position!=='object'){
    const top=Math.max(0,Math.min(Number.isFinite(position)?position:0,limit-(notes.length-1)*pitch))
    return Object.fromEntries(notes.map(({id},i)=>[id,top+i*pitch]))
  }
  const placed=new Map()
  // Reserve existing positions before fitting new notes or off-screen tabs.
  for(const {id} of notes){
    const top=position[id]
    if(Number.isFinite(top)&&top>=0&&top<=limit)
      placed.set(id,nearest(top,[...placed.values()],limit))
  }
  for(const {id} of notes){
    if(!placed.has(id))placed.set(id,nearest(Number.isFinite(position[id])?position[id]:0,[...placed.values()],limit))
  }
  return Object.fromEntries(placed)
}

export function moveBookmark(positions,id,top,height) {
  const {[id]:current,...others}=positions
  const occupied=Object.values(others)
  const limit=Math.max(bottom(height),current,...occupied)
  return {...others,[id]:nearest(top,occupied,limit)}
}
