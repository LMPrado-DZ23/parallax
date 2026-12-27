import type { Dz23Project } from '../../../shared/bridge'

export function UnavailableProjectNotice({projects}: {projects: Dz23Project[]}) {
  const unavailable = projects.filter(project => !project.available)
  if (!unavailable.length) return null
  return <section aria-label="Pastas indisponíveis" className="mb-4 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning">
    <h2 className="font-medium">Pastas indisponíveis</h2>
    <ul className="mt-1 list-disc pl-5">
      {unavailable.map(project => <li key={project.project_id}>
        {project.name} · {project.reason === 'directory_missing' ? 'Pasta não encontrada' : project.reason === 'directory_changed' ? 'Identidade da pasta alterada' : 'Pasta inacessível'}
      </li>)}
    </ul>
    <p className="mt-2">Use “Adicionar pasta” para autorizar a pasta novamente. Uma pasta com identidade diferente recebe um vínculo separado e preserva os dados do vínculo anterior.</p>
  </section>
}
