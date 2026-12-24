/** Apply successful independent gateway responses without erasing previously loaded data. */
export function applyBridgeRefresh<T>(result:PromiseSettledResult<T>, update:(value:T)=>void):boolean {
  if(result.status==='rejected') return false
  update(result.value)
  return true
}

/** Only the newest refresh may update the UI, including its busy and error states. */
export function createBridgeRefreshGeneration() {
  let current=0
  return {
    start:()=>++current,
    isCurrent:(generation:number)=>generation===current,
    invalidate:()=>{current++},
  }
}
