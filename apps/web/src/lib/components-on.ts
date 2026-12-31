/**
 * Whether a project has a component switched on. The parts of a session its pages show (a tab, a
 * figure, a notice) follow its components, never the name of its workflow, so a project type added
 * as a template file shows them too.
 */
export const hasComponent = (
  project: { components?: readonly string[] | undefined },
  componentKey: string,
): boolean => project.components?.includes(componentKey) ?? false;
