import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        PushCenter.shared.start()
        WatchDesk.shared.start()
        return true
    }

    // Apple's token for notifications, or why there's none (PushCenter).
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) { PushCenter.shared.registered(.success(token)) }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) { PushCenter.shared.registered(.failure(error)) }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let controller = WebViewController()
        window.rootViewController = controller
        window.makeKeyAndVisible()
        self.window = window
        Task { await LiveCard.end() } // (one from before: iOS keeps it on the lock screen for hours)
        if let url = connectionOptions.urlContexts.first?.url { controller.loadViewIfNeeded(); controller.open(url) }
        if let link = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb })?.webpageURL { controller.loadViewIfNeeded(); controller.openLink(link) }
        if connectionOptions.shortcutItem?.type == Self.cloud { controller.loadViewIfNeeded(); controller.openCloud() }
        if connectionOptions.shortcutItem?.type == Self.tools { controller.loadViewIfNeeded(); controller.openTools() }
    }

    // The Home Screen quick actions (Info.plist): Cloud agents and the phone's own tools, paired or not.
    private static let cloud = "dev.bridge-ai.phone.cloud"
    private static let tools = "dev.bridge-ai.phone.tools"
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        let controller = window?.rootViewController as? WebViewController
        switch shortcutItem.type {
        case Self.cloud: controller?.openCloud()
        case Self.tools: controller?.openTools()
        default: return completionHandler(false)
        }
        completionHandler(true)
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let url = contexts.first?.url { (window?.rootViewController as? WebViewController)?.open(url) }
    }

    // A pairing link on Bridge AI's relay, from the camera or a web page (a Universal Link: project.yml).
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb, let link = userActivity.webpageURL else { return }
        (window?.rootViewController as? WebViewController)?.openLink(link)
    }

    // The lock screen card goes as the app is left. A little time in the background, for that and for what
    // the page is still sending: iOS stops the app soon after.
    private var background: UIBackgroundTaskIdentifier = .invalid

    func sceneDidEnterBackground(_ scene: UIScene) {
        background = UIApplication.shared.beginBackgroundTask { [weak self] in self?.endBackground() }
        Task { await LiveCard.end() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in self?.endBackground() }
    }

    func sceneWillEnterForeground(_ scene: UIScene) { endBackground() }

    private func endBackground() {
        guard background != .invalid else { return }
        UIApplication.shared.endBackgroundTask(background)
        background = .invalid
    }
}
