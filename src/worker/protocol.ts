import type { DesignSnapshot } from "../designSnapshot";
import type { AssemblyModel } from "../geometry/parts";
import type { GeneratorForm } from "../parameters";

export interface DesignRequest {
  type: "design";
  id: number;
  form: GeneratorForm;
}

export interface AssemblyRequest {
  type: "assembly";
  id: number;
  form: GeneratorForm;
}

export type GeometryRequest = DesignRequest | AssemblyRequest;

export interface DesignSuccess {
  type: "design";
  id: number;
  ok: true;
  snapshot: DesignSnapshot;
}

export interface DesignFailure {
  type: "design";
  id: number;
  ok: false;
  error: string;
}

export interface AssemblySuccess {
  type: "assembly";
  id: number;
  ok: true;
  model: AssemblyModel;
}

export interface AssemblyFailure {
  type: "assembly";
  id: number;
  ok: false;
  error: string;
}

export type GeometryResponse =
  | DesignSuccess
  | DesignFailure
  | AssemblySuccess
  | AssemblyFailure;
