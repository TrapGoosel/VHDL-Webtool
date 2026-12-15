export interface Diagnostic {
  file: string;
  line: number;
  col: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export type FileCategory = 'design' | 'constraint' | 'simulation';
export type SynthTarget = 'xilinx-7' | 'generic';
export type VhdlStandard = 'vhdl-2008' | 'vhdl-93';

export interface XdcPinConstraint {
  portName: string;
  bitIndex?: number;
  packagePin: string;
  ioStandard?: string;
  line: number;
  file: string;
}

export interface XdcClockConstraint {
  name?: string;
  portName: string;
  periodNs: number;
  line: number;
  file: string;
}

export interface VhdlFile {
  id: string;
  name: string;
  content: string;
  category?: FileCategory;
}

export type LogicBit = 'U' | 'X' | '0' | '1' | 'Z' | 'W' | 'L' | 'H' | '-';

export type RangeDir = 'downto' | 'to';

export type VhdlType =
  | { kind: 'std_logic' }
  | { kind: 'vector'; high: number; low: number; dir: RangeDir; signed?: boolean }
  | { kind: 'integer'; low: number; high: number }
  | { kind: 'boolean' }
  | { kind: 'enum'; name: string; literals: string[] }
  | { kind: 'array'; low: number; high: number; dir: RangeDir; elementType: VhdlType };

export type VhdlValue =
  | { kind: 'bit'; val: LogicBit }
  | { kind: 'vector'; bits: LogicBit[]; high: number; low: number; dir: RangeDir; signed?: boolean }
  | { kind: 'integer'; val: number }
  | { kind: 'boolean'; val: boolean }
  | { kind: 'enum'; typeName: string; literal: string; index: number }
  | { kind: 'array'; elements: VhdlValue[]; low: number; high: number; dir: RangeDir };

export type PortDirection = 'in' | 'out' | 'inout' | 'buffer';

export interface SourceSpan {
  file: string;
  line: number;
  col: number;
}

// ---------- AST Types ----------

export interface TypeRef {
  name: string;
  range?: { left: Expr; dir: RangeDir; right: Expr };
  span: SourceSpan;
}

export interface GenericDecl {
  name: string;
  typeRef: TypeRef;
  defaultExpr?: Expr;
  span: SourceSpan;
}

export interface PortDecl {
  name: string;
  direction: PortDirection;
  typeRef: TypeRef;
  defaultExpr?: Expr;
  span: SourceSpan;
}

export interface EntityDecl {
  kind: 'entity';
  name: string;
  generics: GenericDecl[];
  ports: PortDecl[];
  span: SourceSpan;
}

export type DeclItem =
  | { kind: 'type_enum'; name: string; literals: string[]; span: SourceSpan }
  | {
      kind: 'type_array';
      name: string;
      left: Expr;
      dir: RangeDir;
      right: Expr;
      elementTypeRef: TypeRef;
      span: SourceSpan;
    }
  | { kind: 'subtype'; name: string; baseTypeRef: TypeRef; span: SourceSpan }
  | { kind: 'signal'; names: string[]; typeRef: TypeRef; initExpr?: Expr; span: SourceSpan }
  | { kind: 'constant'; names: string[]; typeRef: TypeRef; initExpr: Expr; span: SourceSpan }
  | { kind: 'variable'; names: string[]; typeRef: TypeRef; initExpr?: Expr; span: SourceSpan }
  | {
      kind: 'component';
      name: string;
      generics: GenericDecl[];
      ports: PortDecl[];
      span: SourceSpan;
    };

export interface PackageDecl {
  kind: 'package';
  name: string;
  decls: DeclItem[];
  span: SourceSpan;
}

export interface ArchitectureDecl {
  kind: 'architecture';
  name: string;
  entityName: string;
  decls: DeclItem[];
  stmts: ConcurrentStmt[];
  span: SourceSpan;
}

export interface DesignFile {
  fileName: string;
  packages: PackageDecl[];
  entities: EntityDecl[];
  architectures: ArchitectureDecl[];
  isSnippet?: boolean;
}

// ---------- Expressions & Targets ----------

export type AssignTarget =
  | { kind: 'id'; name: string; span: SourceSpan }
  | { kind: 'index'; target: AssignTarget; index: Expr; span: SourceSpan }
  | { kind: 'slice'; target: AssignTarget; left: Expr; dir: RangeDir; right: Expr; span: SourceSpan };

export interface AggregateAssoc {
  choices: (Expr | { kind: 'range'; left: Expr; dir: RangeDir; right: Expr } | 'others')[];
  value: Expr;
}

export type Expr =
  | { kind: 'id'; name: string; span: SourceSpan }
  | { kind: 'index'; target: Expr; index: Expr; span: SourceSpan }
  | { kind: 'slice'; target: Expr; left: Expr; dir: RangeDir; right: Expr; span: SourceSpan }
  | { kind: 'attr'; target: Expr; attr: string; arg?: Expr; span: SourceSpan }
  | { kind: 'bit_lit'; val: LogicBit; span: SourceSpan }
  | { kind: 'string_lit'; bits: LogicBit[]; raw: string; span: SourceSpan }
  | { kind: 'int_lit'; val: number; span: SourceSpan }
  | { kind: 'bool_lit'; val: boolean; span: SourceSpan }
  | { kind: 'unary'; op: 'not' | '-' | '+'; expr: Expr; span: SourceSpan }
  | {
      kind: 'binary';
      op:
        | '+'
        | '-'
        | '*'
        | '/'
        | 'mod'
        | 'rem'
        | '**'
        | '&'
        | '='
        | '/='
        | '<'
        | '<='
        | '>'
        | '>='
        | 'and'
        | 'or'
        | 'xor'
        | 'nand'
        | 'nor'
        | 'xnor';
      left: Expr;
      right: Expr;
      span: SourceSpan;
    }
  | { kind: 'call'; name: string; args: Expr[]; span: SourceSpan }
  | { kind: 'aggregate'; assocs: AggregateAssoc[]; span: SourceSpan };

// ---------- Concurrent Statements ----------

export interface AssocItem {
  formal?: string;
  actual: Expr | 'open';
  span: SourceSpan;
}

export type ConcurrentStmt =
  | {
      kind: 'signal_assign';
      label?: string;
      target: AssignTarget;
      value: Expr;
      span: SourceSpan;
    }
  | {
      kind: 'cond_assign';
      label?: string;
      target: AssignTarget;
      branches: { value: Expr; cond?: Expr }[];
      span: SourceSpan;
    }
  | {
      kind: 'select_assign';
      label?: string;
      selector: Expr;
      target: AssignTarget;
      branches: { value: Expr; choices: (Expr | 'others')[] }[];
      span: SourceSpan;
    }
  | {
      kind: 'process';
      label?: string;
      sensitivity: string[] | 'all';
      vars: { names: string[]; typeRef: TypeRef; initExpr?: Expr; span: SourceSpan }[];
      stmts: SequentialStmt[];
      span: SourceSpan;
    }
  | {
      kind: 'instantiation';
      label: string;
      targetKind: 'component' | 'entity';
      targetName: string;
      archName?: string;
      genericMap: AssocItem[];
      portMap: AssocItem[];
      span: SourceSpan;
    }
  | {
      kind: 'for_generate';
      label: string;
      param: string;
      left: Expr;
      dir: RangeDir;
      right: Expr;
      decls: DeclItem[];
      stmts: ConcurrentStmt[];
      span: SourceSpan;
    }
  | {
      kind: 'if_generate';
      label: string;
      cond: Expr;
      decls: DeclItem[];
      stmts: ConcurrentStmt[];
      span: SourceSpan;
    };

// ---------- Sequential Statements ----------

export interface IfBranch {
  cond: Expr;
  stmts: SequentialStmt[];
}

export interface CaseAlternative {
  choices: (Expr | 'others')[];
  stmts: SequentialStmt[];
}

export type SequentialStmt =
  | { kind: 'seq_signal_assign'; target: AssignTarget; value: Expr; span: SourceSpan }
  | { kind: 'seq_var_assign'; target: AssignTarget; value: Expr; span: SourceSpan }
  | { kind: 'if'; branches: IfBranch[]; elseStmts: SequentialStmt[]; span: SourceSpan }
  | { kind: 'case'; expr: Expr; alternatives: CaseAlternative[]; span: SourceSpan }
  | {
      kind: 'for_loop';
      param: string;
      left: Expr;
      dir: RangeDir;
      right: Expr;
      stmts: SequentialStmt[];
      span: SourceSpan;
    }
  | { kind: 'while_loop'; cond: Expr; stmts: SequentialStmt[]; span: SourceSpan }
  | { kind: 'null'; span: SourceSpan }
  | { kind: 'report'; message: Expr; severity?: string; span: SourceSpan }
  | { kind: 'assert'; cond: Expr; message?: Expr; severity?: string; span: SourceSpan }
  | { kind: 'wait'; waitForNs?: number; span: SourceSpan };

// ---------- Elaborated Hierarchy Types ----------

export interface ResolvedSignalInfo {
  name: string;
  path: string; // e.g., "top_ampel.u_fsm.state"
  type: VhdlType;
  direction?: PortDirection;
  isPort: boolean;
  isClock?: boolean;
  isReset?: boolean;
  initExpr?: Expr;
  span?: SourceSpan;
}

export interface PortBinding {
  childPortName: string;
  childSignalPath: string;
  direction: PortDirection;
  parentExpr: Expr | 'open';
  parentTarget?: AssignTarget;
}

export interface ElaboratedInstance {
  instanceName: string;
  path: string; // e.g., "top_ampel" or "top_ampel.u_fsm"
  entityName: string;
  archName: string;
  fileName: string;
  generics: Map<string, VhdlValue>;
  constants: Map<string, VhdlValue>;
  types: Map<string, VhdlType>;
  enumLiteralToType: Map<string, { typeName: string; index: number }>;
  signals: Map<string, ResolvedSignalInfo>;
  stmts: ConcurrentStmt[];
  children: ElaboratedInstance[];
  portBindings: PortBinding[];
}

export interface ElaboratedProject {
  topEntity: string;
  topCandidates: string[];
  rootInstance: ElaboratedInstance | null;
  allInstances: ElaboratedInstance[];
  allSignals: Map<string, ResolvedSignalInfo>;
  clocks: string[];
  resets: string[];
  diagnostics: Diagnostic[];
  parsedFiles: Map<string, DesignFile>;
}

// ---------- Schematic & FSM Types ----------

export type SchematicNodeKind =
  | 'input_port'
  | 'output_port'
  | 'submodule'
  | 'dff'
  | 'mux'
  | 'alu_op'
  | 'gate'
  | 'fsm_block'
  | 'comb_block'
  | 'lut'
  | 'carry4'
  | 'fdre'
  | 'ldce'
  | 'inv'
  | 'splitter';

export interface SchematicPin {
  name: string;
  constVal?: string;
}

export interface LutTruthTable {
  inputNames: string[];
  inputSignalPaths: (string | undefined)[];
  rows: { inputs: (0 | 1)[]; output: 0 | 1 }[];
  initHex: string;
  initDec: number;
}

export interface SchematicNode {
  id: string;
  kind: SchematicNodeKind;
  label: string;
  sublabel?: string;
  description?: string;
  signalPath?: string;
  childInstancePath?: string;
  width?: number;
  multiplier?: number;
  inPins?: SchematicPin[];
  outPins?: string[];
  truthTable?: LutTruthTable;
  pinConnections?: { pin: string; net: string; dir: 'in' | 'out'; signalPath?: string }[];
  x: number;
  y: number;
  w: number;
  h: number;
  inputs: string[];
  outputs: string[];
}

export interface SchematicEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromPin?: string;
  toPin?: string;
  fromPinIndex?: number;
  toPinIndex?: number;
  signalPath?: string;
  label: string;
  width: number;
  points: { x: number; y: number }[];
}

export interface CriticalPathResult {
  depth: number;
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  pathLabels: string[];
}

export interface UtilizationSummary {
  luts: number;
  ffs: number;
  latches: number;
  carry4: number;
  ios: number;
}

export interface SchematicGraph {
  instancePath: string;
  entityName: string;
  target?: SynthTarget;
  utilization?: UtilizationSummary;
  nodes: SchematicNode[];
  edges: SchematicEdge[];
  width: number;
  height: number;
  criticalPath: CriticalPathResult;
}

export interface FsmStateNode {
  name: string;
  isReset: boolean;
  outputsSummary: string[];
  x: number;
  y: number;
  r: number;
}

export interface FsmTransition {
  id: string;
  from: string;
  to: string;
  condition: string;
  isSelfLoop: boolean;
  points: { x: number; y: number }[];
  labelX: number;
  labelY: number;
}

export interface ExtractedFsm {
  id: string;
  instancePath: string;
  entityName: string;
  stateSignalName: string;
  stateSignalPath: string;
  typeName: string;
  states: FsmStateNode[];
  transitions: FsmTransition[];
  width: number;
  height: number;
}

export interface ConsoleLogEntry {
  id: number;
  timeNs: number;
  cycle: number;
  severity: 'info' | 'warning' | 'error';
  source: string;
  message: string;
}

export interface WaveformHistory {
  times: number[];
  cycles: number[];
  signals: Map<string, VhdlValue[]>;
}
