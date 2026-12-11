import { bootstrapAccount } from "./appwrite-bootstrap.js";
import { installBookingBridge } from "./booking-bridge.js";
import "../styles/ui-refinements.css";

installBookingBridge();
window.qrbixAuthReady = bootstrapAccount();
void import("../app.js");
