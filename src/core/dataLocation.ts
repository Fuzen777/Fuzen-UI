export type DataLocationKind = "local" | "appdata";

export interface DataLocationState {
  dataLocation: DataLocationKind;
  canUseLocalData: boolean;
  dataFolder: string;
  otherDataFolder: string;
  readOnlyReason?: string | null;
}

/** Returns a concise sentence describing where app data is currently stored. */
export function describeDataLocation(state: DataLocationState): string {
  if (state.dataLocation === "local") {
    return "Stored next to the app so you can move or back up the folder together.";
  }
  if (!state.canUseLocalData) {
    return "Stored in Windows AppData.";
  }
  return "Stored in Windows AppData. Turn on to move your data beside the app on restart.";
}

/** Returns the confirmation prompt line explaining where data moves on restart. */
export function describeDataMovePrompt(toLocal: boolean): string {
  return toLocal ? "Moving beside the app:" : "Moving to Windows AppData:";
}
