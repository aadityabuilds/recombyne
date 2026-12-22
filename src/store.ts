import { createStore, combineReducers, applyMiddleware, compose } from "redux";
import { tg_modalState } from "@teselagen/ui";
import { vectorEditorReducer as VectorEditor, vectorEditorMiddleware } from "@teselagen/ove";
import thunk from "redux-thunk";
import { reducer as form } from "redux-form";

declare global {
  interface Window {
    __REDUX_DEVTOOLS_EXTENSION_COMPOSE__?: (opts: Record<string, unknown>) => typeof compose;
    global?: Window;
  }
}

const composeEnhancer =
  window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__?.({
    actionsBlacklist: ["HOVEREDANNOTATIONUPDATE", "HOVEREDANNOTATIONCLEAR"],
    latency: 1000,
    name: "openVE",
  }) || compose;

const store = createStore(
  combineReducers({
    form,
    tg_modalState,
    VectorEditor: VectorEditor(),
  }),
  undefined,
  composeEnhancer(applyMiddleware(thunk, vectorEditorMiddleware))
);

export type AppStore = typeof store;
export default store;
