// Draft editing of a client's Duda site, with the maker key's client assignments.
// Allowed on any active Duda site of a client the maker key is assigned. Production also needs DUDA_EDITING=on.
// Every write is backed up first and recorded in the permanent site edit log.
import { dudaEditTool } from "../../../lib/duda-edit";

export default dudaEditTool("SLOS_MAKER_KEY");
