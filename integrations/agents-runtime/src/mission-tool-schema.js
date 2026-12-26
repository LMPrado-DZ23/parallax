import {ROLES, TARGET_PATTERN} from './constants.js';
import {TASK_TYPES} from './routing-stats.js';

export function missionPlanSchema(limits, {plain, text, outputFields}) {
  return {type: 'object', additionalProperties: false, required: ['nodes'], description: 'Task graph (up to 30 nodes).', properties: {nodes: {type: 'array', minItems: 1, maxItems: 30, items: {
          type: 'object', additionalProperties: false, required: ['id', 'prompt'], properties: {
            id: {type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$', description: 'Unique node id.'}, title: plain(200, 'Short title.'),
            role: {type: 'string', enum: ROLES, default: 'worker'}, prompt: text(limits.maxPromptChars, 'Task for this node.'),
            executor: {type: 'string', enum: ['delegate', 'acp', 'cli'], description: 'Select provider delegation or a trusted local executor. CLI nodes require cli_id.'},
            target: {type:'string', pattern:TARGET_PATTERN, description:'Provider target for this node, or auto for routing.'},
            cli_id: {type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$', description: 'Required only for executor cli. A trusted host validates whether this exact local CLI can act in the selected worker or reviewer role.'},
            depends_on: {type: 'array', maxItems: 30, uniqueItems: true, items: {type: 'string', maxLength: 64}}, task_type: {type: 'string', enum: TASK_TYPES},
            output_schema: outputFields.output_schema,
            max_attempts: {type: 'integer', minimum: 1, maximum: 3, default: 2}}}}}};
}
