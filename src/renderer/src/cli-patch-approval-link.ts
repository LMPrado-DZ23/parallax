export interface CliPatchArtifactBinding {
  missionId: string
  sha256: string
  content: string
}

export function linkPreparedCliPatchApproval(
  args: Record<string, unknown>, workspacePath: string, artifact: CliPatchArtifactBinding | null,
): Record<string, unknown> {
  if (!artifact || args.workspace !== workspacePath || args.patch !== artifact.content) return args
  return {...args,cli_mission_id:artifact.missionId,cli_patch_sha256:artifact.sha256}
}
