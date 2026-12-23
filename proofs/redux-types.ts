// Compile against public package exports and generated declarations with strict mode.
import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { SharedMap } from 'heaplark';
import {
  heaplarkMiddlewareOptions, createHeapLarkDevToolsOptions,
  createSharedMapValueSelector, createSharedMapEntrySelector,
  createHeapLarkCodec, setSharedMapValue,
  encodeHeapLarkState, decodeHeapLarkState,
  serializeHeapLarkState, deserializeHeapLarkState,
  type HeapLarkCheckpointOptions, type HeapLarkStatePacket,
} from 'heaplark/redux';
const initialState = { ways: new SharedMap('number'), selected: 'a' };
const slice = createSlice({ name: 'map', initialState, reducers: {
  set(state, action: PayloadAction<{ id: string; value: number }>) {
    state.ways = setSharedMapValue(state.ways, action.payload.id, action.payload.value);
  },
} });
const store = configureStore({ reducer: slice.reducer,
  middleware: getDefaultMiddleware => getDefaultMiddleware(heaplarkMiddlewareOptions),
  devTools: createHeapLarkDevToolsOptions({ mode: 'portable' }),
});
type State = ReturnType<typeof store.getState>;
const selector = createSharedMapValueSelector((state: State) => state.ways, state => state.selected);
const result: number | undefined = selector(store.getState());
const selectById = createSharedMapEntrySelector((state: State) => state.ways, (_state: State, id: string) => id);
const byId: number | undefined = selectById(store.getState(), 'a');
// @ts-expect-error keys must be strings
selectById(store.getState(), 1);
store.dispatch(slice.actions.set({ id: 'a', value: 1 }));
const options: HeapLarkCheckpointOptions = { maxBytes: 1024 * 1024 };
const packet: HeapLarkStatePacket = encodeHeapLarkState(store.getState(), options);
const binaryRestored: unknown = decodeHeapLarkState(packet);
const textRestored: unknown = deserializeHeapLarkState(serializeHeapLarkState(store.getState()));
const logicalRestored: unknown = createHeapLarkCodec().parse(createHeapLarkCodec().stringify(store.getState()));
void [result, byId, binaryRestored, textRestored, logicalRestored];
