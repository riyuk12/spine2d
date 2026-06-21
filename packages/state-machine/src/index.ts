/**
 * @s2d/state-machine — public barrel.
 *
 * See CONTRACT.md for the API surface guarantee.
 */

export {
  InputType,
  type Condition,
  type ConditionGroup,
  type Input,
  type InputValues,
  type State,
  type StateMachine,
  type Transition,
} from './types.js';

export {
  evaluateBlendTree1D,
  evaluateBlendTree2D,
  type BlendResult,
  type BlendTree,
  type BlendTree1D,
  type BlendTree2D,
  type BlendTreeNode1D,
  type BlendTreeNode2D,
} from './blend-tree.js';

export {
  evaluateCondition,
  evaluateGroup,
  forEachLeafCondition,
  inputIndexMap,
} from './conditions.js';

export {
  StateMachineRuntime,
  type RuntimeSnapshot,
  type SamplerFactory,
} from './runtime.js';

export {
  fromBinary,
  fromDocument,
  toBinary,
  toDocument,
  type BinaryBlendTree,
  type BinaryBlendTree1D,
  type BinaryBlendTree2D,
  type BinaryCondition,
  type BinaryConditionGroup,
  type BinaryState,
  type BinaryStateMachine,
  type BinaryTransition,
} from './serialize.js';

export {
  validateMachine,
  type Severity,
  type ValidationIssue,
} from './validate.js';
