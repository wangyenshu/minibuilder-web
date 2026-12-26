package webair
{
	import flash.external.ExternalInterface;

	/**
	 * Entry point of the bridge to web.js.
	 *
	 * Package webair replaces the Adobe AIR classes used by MiniBuilder. Each class implements the subset of the
	 * AIR API that MiniBuilder calls, with the original names and signatures. Operations that need the host page
	 * are forwarded to the global JavaScript function mbAir(playerId, operation, ...args).
	 * The operations are listed in docs/architecture.md.
	 */
	public class Air
	{
		public static function call(operation:String, ...args):*
		{
			return ExternalInterface.call.apply(null, ['mbAir', ExternalInterface.objectID, operation].concat(args));
		}

		/** Path of the project assigned to this player, or null if the player shows the startup window. */
		public static function get project():String
		{
			return call('project') as String;
		}
	}
}
