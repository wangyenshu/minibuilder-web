package webair
{
	import flash.net.URLRequest;

	/** Replaces flash.net.navigateToURL. A file:// URL runs that SWF in a new tab of the page, other URLs open a browser tab. */
	public function navigateToURL(request:URLRequest, window:String = null):void
	{
		Air.call('open', request.url);
	}
}
