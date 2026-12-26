package ro.minibuilder;

import java.io.*;
import java.nio.charset.StandardCharsets;

import flex2.tools.oem.Application;
import flex2.tools.oem.ProgressMeter;

/**
 * Replaces Servlet.java for running the compile server in a browser. It accepts the same
 * &lt;command name="compile"&gt; documents and passes them to the unmodified CompileManager.
 *
 * Protocol: the client writes the document to /tmp/ID.xml and sends the line "ID" to standard input.
 * The server writes the compiler log to /tmp/ID.log. Status messages are lines on standard output:
 *
 *   &#64;MB ready                 the server accepts requests
 *   &#64;MB progress ID PERCENT   progress of a request
 *   &#64;MB done ID               /tmp/ID.log is complete
 */
public class WebServer implements Runnable {

	public static void main(String[] args) {
		// The compiler is deeply recursive and needs a larger stack than the main thread provides.
		new Thread(null, new WebServer(), "compiler", 64 << 20).start();
	}

	public void run() {
		try {
			new Application();   // its static initializer sets application.home, as in Servlet.init()
			BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
			say("ready");
			for (String id; (id = in.readLine()) != null; ) compile(id.trim());
		} catch (IOException e) {
			e.printStackTrace();
		}
	}

	private void compile(final String id) throws IOException {
		String log;
		try {
			log = CompileManager.inst().compile(XML.create(new FileInputStream("/tmp/" + id + ".xml")), new ProgressMeter() {
				public void start() { }
				public void percentDone(int percent) { say("progress " + id + " " + percent); }
				public void end() { }
			});
		} catch (Throwable e) {
			e.printStackTrace();
			log = "-1|-1|-1|error||" + e;
		}
		try (Writer out = new OutputStreamWriter(new FileOutputStream("/tmp/" + id + ".log"), StandardCharsets.UTF_8)) {
			out.write(log == null ? "" : log);
		}
		say("done " + id);
	}

	private static void say(String text) {
		System.out.println("@MB " + text);
		System.out.flush();
	}
}
