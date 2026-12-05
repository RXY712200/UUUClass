package module

// punchStartReady is the order-independent gate shared by Host and relay punch
// state machines. Survey completion is not connectivity success; the
// authenticated prep.Run still has to finish.
func punchStartReady(prepared, hasLocal, hasRemote, started bool) bool {
	return prepared && hasLocal && hasRemote && !started
}
