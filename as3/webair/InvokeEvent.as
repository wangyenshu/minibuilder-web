package webair
{
	import flash.events.Event;

	/** Replaces flash.events.InvokeEvent. */
	public class InvokeEvent extends Event
	{
		public static const INVOKE:String = 'invoke';
		public var arguments:Array = [];

		public function InvokeEvent(type:String) { super(type); }
	}
}
