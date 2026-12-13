package api

import (
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/QueerGlobal/hub-framework/adapter/config/yaml"
	"github.com/QueerGlobal/hub-framework/adapter/handler/requesthandler"
	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/service/logging"
	"github.com/QueerGlobal/hub-framework/service/remoteforward"
	"github.com/QueerGlobal/hub-framework/service/target"
	"github.com/QueerGlobal/hub-framework/service/task/builtin"
	"github.com/QueerGlobal/hub-framework/service/task/remote"
	"github.com/rs/zerolog"
)

type Application struct {
	ApplicationName string
	ApplicationHome string
	PrivatePort     int
	PublicPort      int
	CustomTaskTypes []entity.TaskConstructor
	CustomTargets   []entity.TargetConstructor
	LogLevel        LogLevel
	Hub             Hub
	PublicHandler   *requesthandler.RequestHandler
	PrivateHandler  *requesthandler.RequestHandler
	Logger          *zerolog.Logger
	listenHTTP      bool
	targetTypes     []namedTarget
	taskTypes       []namedTask
}

// namedTarget and namedTask are registrations requested through
// WithTargetType and WithTaskType; Start applies them after the built-ins.
type namedTarget struct {
	name        string
	constructor entity.TargetConstructor
}

type namedTask struct {
	name        string
	constructor entity.TaskConstructor
}

// WithTargetType registers a target type under name when the application
// starts, so aggregate YAML can refer to it as `target: {type: <name>}`. Use
// it to inject application dependencies (a repository, a clock) through the
// constructor's closure. A later registration of the same name wins, so an
// application can replace a built-in.
func WithTargetType(name string, constructor entity.TargetConstructor) Option {
	return func(a *Application) {
		a.targetTypes = append(a.targetTypes, namedTarget{name: name, constructor: constructor})
	}
}

// WithTaskType registers a workflow task type under name when the
// application starts.
func WithTaskType(name string, constructor entity.TaskConstructor) Option {
	return func(a *Application) {
		a.taskTypes = append(a.taskTypes, namedTask{name: name, constructor: constructor})
	}
}

type Option func(*Application)

// WithCustomTargets stores target constructors on the application.
//
// Deprecated: the constructors carry no name, so they are never registered.
// Use WithTargetType.
func WithCustomTargets(targets ...entity.TargetConstructor) Option {
	return func(a *Application) {
		a.CustomTargets = targets
	}
}

// WithCustomTasks stores task constructors on the application.
//
// Deprecated: the constructors carry no name, so they are never registered.
// Use WithTaskType.
func WithCustomTasks(targets ...entity.TaskConstructor) Option {
	return func(a *Application) {
		a.CustomTaskTypes = targets
	}
}

func WithLogLevel(level LogLevel) Option {
	return func(a *Application) {
		a.LogLevel = level
	}
}

func WithPublicPort(port int) Option {
	return func(a *Application) {
		a.PublicPort = port
	}
}

func WithPrivatePort(port int) Option {
	return func(a *Application) {
		a.PrivatePort = port
	}
}

func WithApplicationHome(home string) Option {
	return func(app *Application) {
		app.ApplicationHome = home
	}
}

// WithHTTPListen controls whether Start opens its own HTTP listener on PublicPort.
func WithHTTPListen(listen bool) Option {
	return func(app *Application) {
		app.listenHTTP = listen
	}
}

func NewApplication(applicationName string, opts ...Option) *Application {
	// Default settings
	s := Application{
		ApplicationHome: "./",
		ApplicationName: applicationName,
		PrivatePort:     3532,
		PublicPort:      3531,
		CustomTaskTypes: make([]entity.TaskConstructor, 0),
		CustomTargets:   make([]entity.TargetConstructor, 0),
		LogLevel:        InfoLevel,
		listenHTTP:      true,
	}
	// Apply functional options
	for _, opt := range opts {
		opt(&s)
	}

	return &s
}

func (a *Application) registerBuiltinTargets() error {
	// Register the LogWriter task type
	noopTargetConstructor := entity.TargetConstructorFromFunction(target.NewNoop)
	entity.RegisterTargetType("Noop", noopTargetConstructor)

	// Register other built-in targets here if needed
	return nil
}

func (a *Application) registerBuiltinTaskTypes() error {
	// Register the LogWriter task type
	logWriterTaskConstructor := entity.TaskConstructorFromFunction(builtin.NewLogWriterTask)
	entity.RegisterTaskType("LogWriter", logWriterTaskConstructor)

	// Register the RequestLogger task type
	requestLoggerTaskConstructor := entity.TaskConstructorFromFunction(builtin.NewRequestLoggerTask)
	entity.RegisterTaskType("RequestLogger", requestLoggerTaskConstructor)

	// Register the ResponseLogger task type
	responseLoggerTaskConstructor := entity.TaskConstructorFromFunction(builtin.NewResponseLoggerTask)
	entity.RegisterTaskType("ResponseLogger", responseLoggerTaskConstructor)

	// Register the HttpForwardingService task type
	remoteTaskConstructor := entity.TaskConstructorFromFunction(remote.NewForwardingService)
	entity.RegisterTaskType("HttpService", remoteTaskConstructor)

	// Authenticate a shared bearer secret and record the principal.
	entity.RegisterTaskType("BearerTokenAuth", entity.TaskConstructorFromFunction(builtin.NewBearerTokenAuthTask))

	// Validate request bodies against a registered JSON Schema.
	entity.RegisterTaskType("JSONSchemaValidator", entity.TaskConstructorFromFunction(builtin.NewJSONSchemaValidatorTask))

	// Register other built-in tasks here if needed

	return nil
}

// registerApplicationTypes applies WithTargetType and WithTaskType
// registrations, after the built-ins so an application may replace one.
func (a *Application) registerApplicationTypes() {
	for _, task := range a.taskTypes {
		entity.RegisterTaskType(task.name, task.constructor)
	}
	for _, target := range a.targetTypes {
		entity.RegisterTargetType(target.name, target.constructor)
	}
}

// Handler returns the hub's public HTTP handler once Start has run, or nil.
func (a *Application) Handler() http.Handler {
	if a.PublicHandler == nil {
		return nil
	}
	return a.PublicHandler
}

func (a *Application) createHub(applicationName string) (Hub, error) {
	logging.SetLogLevel(a.LogLevel.ToZeroLogLevel())
	logger := logging.GetLogger()

	hub, err := entity.NewHub(logger, applicationName)
	if err != nil {
		logger.Err(err).Msgf("error initializing hub")
		return nil, err
	}

	return hub, err
}

func (a *Application) startHub() error {
	hub := a.Hub.(*entity.Hub)

	publicHandler := requesthandler.NewRequestHandler(a.PublicPort, hub)
	//privateHandler := requesthandler.NewRequestHandler(a.PrivatePort, hub)

	if a.listenHTTP {
		handlerWG := sync.WaitGroup{}
		if err := publicHandler.Start(&handlerWG); err != nil {
			log.Print("error initializing public handler ")
			log.Println(err)
			return err
		}
	}

	/*
		TODO:  Registering both the public and private handlers creates
		a conlfict where the private handler is not able to start
		as the public handler is already running.

			if err := privateHandler.Start(&handlerWG); err != nil {
				log.Print("error initializing private handler ")
				log.Println(err)
				return nil, nil, err
			}
	*/

	a.PrivateHandler = nil // temporary until we have a private handler
	a.PublicHandler = publicHandler

	return nil
}

func (a *Application) Start() error {
	// create the hub
	hub, err := a.createHub(a.ApplicationName)
	if err != nil {
		err = fmt.Errorf("failed to start hub service: %w", err)
		log.Println(err)
		return err
	}

	a.Hub = hub

	err = a.registerBuiltinTaskTypes()
	if err != nil {
		err = fmt.Errorf("failed to register built-in tasks: %w", err)
		log.Println(err)
		return err
	}

	err = a.registerBuiltinTargets()
	if err != nil {
		err = fmt.Errorf("failed to register built-in targets: %w", err)
		log.Println(err)
		return err
	}

	a.registerApplicationTypes()

	configurer := yaml.NewConfigurer(a.ApplicationHome)

	if hub == nil {
		return fmt.Errorf("failed to create hub")
	}

	// configure based on the yaml files
	err = configurer.ConfigureHub(hub.(*entity.Hub))
	if err != nil {
		err = fmt.Errorf("failed to configure hub: %w", err)
		log.Println(err)
		return err
	}

	// start the hub
	if err := a.startHub(); err != nil {
		err = fmt.Errorf("failed to start hub service: %w", err)
		log.Println(err)
		return err
	}

	return nil
}

func (a *Application) Stop() error {
	remoteforward.FlushInitializedSentry(2 * time.Second)
	return nil
}
