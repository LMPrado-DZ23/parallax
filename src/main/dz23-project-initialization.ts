import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'

const PROJECT_ID=/^parallax-[a-f0-9]{32}$/

export async function initializeAuthorizedProject<T>(input:{project_id:string;workspace?:string;repository?:string;branch?:string},context:{
  registeredProjectId:string;registeredWorkspace:string;selectedProjectId:string;selectedWorkspace:string
},initialize:(fields:{project_id:string;workspace:string;repository:string;branch?:string})=>Promise<T>):Promise<T>{
  if(!input||!PROJECT_ID.test(input.project_id)||input.project_id!==context.registeredProjectId
      ||input.project_id!==context.selectedProjectId) throw new Error('Project initialization is not authorized for the selected Parallax project.')
  const [registered,selected]=await Promise.all([realpath(context.registeredWorkspace),realpath(context.selectedWorkspace)])
  const same=(left:string,right:string)=>process.platform==='win32'
    ? resolve(left).toLocaleLowerCase('en-US')===resolve(right).toLocaleLowerCase('en-US')
    : resolve(left)===resolve(right)
  if(!same(registered,selected)) throw new Error('The registered project does not match the selected Parallax workspace.')
  if(input.workspace!==undefined){
    const requested=await realpath(input.workspace)
    if(!same(requested,selected)) throw new Error('The requested workspace does not match the selected Parallax project.')
  }
  return initialize({project_id:input.project_id,workspace:registered,repository:input.repository??registered,
    ...(input.branch===undefined?{}:{branch:input.branch})})
}
